"""HTTP Basic Auth checked against an Apache-style .htpasswd file (bcrypt entries, made with `htpasswd -B`)."""
import asyncio
import base64
import binascii
import hashlib
import logging
import time
from collections import defaultdict, deque
from pathlib import Path

import bcrypt

logger = logging.getLogger("app.auth")

REALM = "Resume Analyzer"

# After MAX_FAILURES wrong logins from one address within WINDOW seconds, that address gets 429 until
# the oldest failure is older than WINDOW.
MAX_FAILURES = 10
WINDOW = 15 * 60
# Checked when the user name is unknown, so a wrong name takes as long as a wrong password and the
# response time does not reveal which user names exist.
_DUMMY_HASH = bcrypt.hashpw(b"not-a-real-password", bcrypt.gensalt(rounds=12))
# Only a proxy on this machine (the Cloudflare tunnel, nginx) may say who the real caller is.
_TRUSTED_PROXIES = {"127.0.0.1", "::1"}


class HtpasswdFile:
    """Reads the file again whenever it changes, so users can be added or removed without a restart."""

    def __init__(self, path: Path):
        self.path = path
        self._mtime: float | None = None
        self._missing = False
        self._users: dict[str, bytes] = {}
        # sha256 of an Authorization header already checked -> the stored hash it matched
        self._verified: dict[bytes, bytes] = {}

    def users(self) -> dict[str, bytes]:
        try:
            mtime = self.path.stat().st_mtime
        except OSError:
            if not self._missing:
                logger.error("Password file %s is missing: every request is refused", self.path)
            self._missing = True
            self._mtime, self._users, self._verified = None, {}, {}
            return {}
        self._missing = False
        if mtime != self._mtime:
            self._users = _parse(self.path)
            self._verified = {}
            self._mtime = mtime
            logger.info("Loaded %d user(s) from %s", len(self._users), self.path)
        return self._users

    async def check(self, header: str) -> str | None:
        """Returns the user name when the Authorization header holds valid credentials."""
        credentials = _decode(header)
        if credentials is None:
            return None
        user, password = credentials
        stored = self.users().get(user)
        if stored is None:
            await asyncio.to_thread(bcrypt.checkpw, password.encode(), _DUMMY_HASH)
            return None
        digest = hashlib.sha256(header.encode()).digest()
        if self._verified.get(digest) == stored:
            return user
        # bcrypt is slow by design; keep it off the event loop
        if not await asyncio.to_thread(bcrypt.checkpw, password.encode(), stored):
            return None
        self._verified[digest] = stored
        return user


def _parse(path: Path) -> dict[str, bytes]:
    users = {}
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        user, sep, hashed = line.partition(":")
        if not sep or not user:
            logger.warning("%s line %d is not user:hash, skipped", path.name, number)
            continue
        if not hashed.startswith(("$2y$", "$2b$", "$2a$")):
            logger.warning("%s line %d (%s) is not a bcrypt hash, skipped. Create it with: htpasswd -B", path.name, number, user)
            continue
        # Apache writes $2y$, the same algorithm the bcrypt library calls $2b$
        users[user] = ("$2b$" + hashed[4:]).encode()
    return users


def _decode(header: str) -> tuple[str, str] | None:
    scheme, _, value = header.partition(" ")
    if scheme.lower() != "basic":
        return None
    try:
        decoded = base64.b64decode(value.strip(), validate=True).decode("utf-8")
    except (binascii.Error, UnicodeDecodeError):
        return None
    user, sep, password = decoded.partition(":")
    return (user, password) if sep else None


def client_ip(scope) -> str:
    """The caller's address. Behind a tunnel or proxy on this machine the real address is in a header.

    CF-Connecting-IP (set by Cloudflare, which overwrites any value the caller sends) wins over
    X-Forwarded-For. The headers are ignored unless the connection itself comes from 127.0.0.1 / ::1,
    otherwise anyone could pick a fresh address for every guess.
    """
    peer = (scope.get("client") or ("?",))[0]
    if peer in _TRUSTED_PROXIES:
        headers = dict(scope["headers"])
        forwarded = headers.get(b"cf-connecting-ip") or headers.get(b"x-forwarded-for", b"").split(b",")[0]
        forwarded = forwarded.strip().decode("latin-1")
        if forwarded:
            return forwarded
    return peer


class FailureLimiter:
    def __init__(self, max_failures: int = MAX_FAILURES, window: float = WINDOW):
        self.max_failures = max_failures
        self.window = window
        self._failures: dict[str, deque] = defaultdict(deque)

    def _recent(self, ip: str) -> int:
        failures = self._failures.get(ip)
        if not failures:
            return 0
        cutoff = time.monotonic() - self.window
        while failures and failures[0] < cutoff:
            failures.popleft()
        if not failures:
            del self._failures[ip]
        return len(failures)

    def blocked(self, ip: str) -> bool:
        return self._recent(ip) >= self.max_failures

    def record(self, ip: str) -> None:
        self._failures[ip].append(time.monotonic())


class BasicAuthMiddleware:
    def __init__(self, app, htpasswd: HtpasswdFile):
        self.app = app
        self.htpasswd = htpasswd
        self.limiter = FailureLimiter()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        ip = client_ip(scope)
        if self.limiter.blocked(ip):
            logger.warning("Refused %s: too many failed logins", ip)
            await send({
                "type": "http.response.start",
                "status": 429,
                "headers": [
                    (b"content-type", b"text/plain; charset=utf-8"),
                    (b"retry-after", str(WINDOW).encode()),
                ],
            })
            await send({"type": "http.response.body", "body": b"Too many failed logins. Try again in 15 minutes."})
            return
        headers = dict(scope["headers"])
        header = headers.get(b"authorization", b"").decode("latin-1")
        user = await self.htpasswd.check(header) if header else None
        if user is not None:
            return await self.app(scope, receive, send)
        if header:
            self.limiter.record(ip)
            logger.warning("Failed login for %r from %s", (_decode(header) or ("?",))[0], ip)
        await send({
            "type": "http.response.start",
            "status": 401,
            "headers": [
                (b"www-authenticate", f'Basic realm="{REALM}", charset="UTF-8"'.encode()),
                (b"content-type", b"text/plain; charset=utf-8"),
            ],
        })
        await send({"type": "http.response.body", "body": b"Login required"})
