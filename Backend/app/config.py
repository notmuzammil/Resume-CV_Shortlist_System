import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

BACKEND_DIR = Path(__file__).resolve().parent.parent

LLM_REASONING_EFFORT = os.getenv("LLM_REASONING_EFFORT", "low").strip()
LLM_TIMEOUT = int(os.getenv("LLM_TIMEOUT", "90"))
LLM_CONCURRENCY = int(os.getenv("LLM_CONCURRENCY", "3"))

MAX_RESUMES = int(os.getenv("MAX_RESUMES", "20"))
MAX_FILE_BYTES = int(os.getenv("MAX_FILE_MB", "10")) * 1024 * 1024
# seconds between keep-alive pings on /api/screen while the model works (Cloudflare drops quiet connections)
PING_SECONDS = float(os.getenv("PING_SECONDS", "20"))

CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:8400").split(",") if o.strip()]

# Basic Auth password file, relative to Backend/. Set it empty to turn the login off (local development only).
_htpasswd = os.getenv("HTPASSWD_FILE", ".htpasswd").strip()
HTPASSWD_FILE = BACKEND_DIR / _htpasswd if _htpasswd else None

LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").strip().upper()
LOG_DIR = BACKEND_DIR / os.getenv("LOG_DIR", "logs").strip()
LOG_RETENTION_DAYS = int(os.getenv("LOG_RETENTION_DAYS", "30"))
# keep every finished shortlist as JSON in LOG_DIR/screenings/ (holds candidates' personal data; for review/tuning)
SAVE_SCREENINGS = os.getenv("SAVE_SCREENINGS", "true").strip().lower() in ("1", "true", "yes")


@dataclass(frozen=True)
class Provider:
    id: str
    label: str
    base_url: str
    api_key: str
    models: tuple[str, ...]
    fallback_model: str
    reasoning_effort: str
    timeout: int
    concurrency: int
    # context window the server runs with, 0 = unknown; used to warn about cut-off prompts
    context_length: int = 0
    # ask for a JSON object response so the model cannot return malformed JSON
    json_mode: bool = False
    # stream the answer: bytes keep flowing, so a tunnel (Cloudflare drops requests silent for 100s) stays open
    stream: bool = False
    # where an Ollama-style provider runs: "local" (this PC's GPU) or "colab" (the Colab worker), "" = not set
    target: str = ""


# {NAME}_TARGET picks one of these: the URL comes from {NAME}_{TARGET}_URL (or _HOST)
TARGETS = {"local": "local CUDA", "colab": "Colab GPU"}


def _truthy(value: str) -> bool:
    return value.strip().lower() in ("1", "true", "yes")


def _host_url(host: str) -> str:
    if not host:
        return ""
    if "://" not in host:
        host = f"http://{host}"
    url = host.rstrip("/").replace("://0.0.0.0", "://127.0.0.1")
    return url if url.endswith("/v1") else f"{url}/v1"


def _load_providers() -> tuple[dict[str, Provider], list[dict], dict[str, str]]:
    """Providers that can be used, the ones left out (shown in the UI as not set up) and id aliases.

    An Ollama-style provider with {NAME}_TARGET offers every target that has a URL, each as its own
    provider ("ollama-local", "ollama-colab"), so the UI can switch between them; {NAME}_TARGET picks the
    default one, and the plain id ("ollama") stays an alias for it.
    """
    names = [n.strip().upper() for n in os.getenv("LLM_PROVIDERS", "").split(",") if n.strip()]
    if not names:
        names = ["LLM"]
    providers, unavailable, aliases = {}, [], {}
    for name in names:
        def get(key: str, default: str = "") -> str:
            return os.getenv(f"{name}_{key}", default).strip()

        base_id = "default" if name == "LLM" else name.lower()
        base_label = get("LABEL", "AI model" if name == "LLM" else name.title())
        api_key = get("API_KEY")
        target = get("TARGET").lower()
        if target:
            if target not in TARGETS:
                raise SystemExit(f"{name}_TARGET={target} is not valid: use {' or '.join(TARGETS)}")
            # the chosen target first, so it is listed first and is the default
            choices = [(t, _host_url(get(f"{t.upper()}_URL") or get(f"{t.upper()}_HOST")))
                       for t in dict.fromkeys([target, *TARGETS])]
        else:
            choices = [("", get("BASE_URL") or _host_url(get("HOST")))]
        for t, base_url in choices:
            def tuned(key: str, default: str) -> str:
                # a target can have its own value ({NAME}_LOCAL_CONCURRENCY), e.g. a bigger GPU than Colab's
                return (get(f"{t.upper()}_{key}") if t else "") or get(key, default)

            if "xxxx" in base_url:  # still the .env.example placeholder
                base_url = ""
            provider_id = f"{base_id}-{t}" if t else base_id
            label = f"{base_label.split(' (')[0]} ({TARGETS[t]})" if t else base_label
            if not base_url or "xxxx" in api_key:
                reason = "API key not set in Backend/.env" if base_url else (
                    f"Set {name}_{t.upper()}_URL in Backend/.env" if t == "colab" else
                    f"Set {name}_{t.upper()}_HOST in Backend/.env" if t else f"Set {name}_BASE_URL in Backend/.env")
                unavailable.append({"id": provider_id, "label": label, "kind": t or "api", "reason": reason})
                continue
            if t == target:
                aliases[base_id] = provider_id
            providers[provider_id] = Provider(
                id=provider_id,
                label=label,
                base_url=base_url,
                api_key=api_key,
                models=tuple(m.strip() for m in get("MODELS", get("MODEL")).split(",") if m.strip()),
                fallback_model=get("FALLBACK_MODEL"),
                reasoning_effort=get("REASONING_EFFORT", LLM_REASONING_EFFORT),
                timeout=int(tuned("TIMEOUT", str(LLM_TIMEOUT))),
                concurrency=int(tuned("CONCURRENCY", str(LLM_CONCURRENCY))),
                context_length=int(tuned("CONTEXT_LENGTH", "0")),
                json_mode=_truthy(get("JSON_MODE", "false")),
                # a Colab worker is always behind a Cloudflare tunnel, so it streams unless told otherwise
                stream=_truthy(get("STREAM", "true" if t == "colab" else "false")),
                target=t,
            )
    return providers, unavailable, aliases


PROVIDERS, UNAVAILABLE_PROVIDERS, PROVIDER_ALIASES = _load_providers()


def provider_id(value: str) -> str:
    """The provider id for a name or id from .env or a request ("OLLAMA" -> the default target's id)."""
    value = (value or "").strip().lower()
    return PROVIDER_ALIASES.get(value, value)


DEFAULT_PROVIDER = provider_id(os.getenv("LLM_DEFAULT_PROVIDER", "")) or next(iter(PROVIDERS), "")
DEFAULT_MODEL = os.getenv("LLM_DEFAULT_MODEL", "").strip()


def llm_configured() -> bool:
    return bool(PROVIDERS)
