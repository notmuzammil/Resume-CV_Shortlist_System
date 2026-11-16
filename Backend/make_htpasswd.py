"""Add or update a user in Backend/.htpasswd (bcrypt, same format as `htpasswd -B`).

Usage:  python make_htpasswd.py <username>            asks for the password
        python make_htpasswd.py <username> --delete   removes the user
Set HTPASSWD_PASSWORD to give the password without a prompt (used by the Colab setup).
The running app picks up changes on the next request; no restart needed.
"""
import getpass
import os
import sys
from pathlib import Path

import bcrypt

PATH = Path(__file__).resolve().parent / ".htpasswd"


def main() -> None:
    if len(sys.argv) < 2 or ":" in sys.argv[1]:
        sys.exit(__doc__)
    user = sys.argv[1]
    lines = PATH.read_text(encoding="utf-8").splitlines() if PATH.exists() else []
    lines = [line for line in lines if line.partition(":")[0] != user]
    if "--delete" in sys.argv[2:]:
        print(f"Removed {user}")
    else:
        from_env = os.environ.get("HTPASSWD_PASSWORD", "")
        password = from_env or getpass.getpass(f"Password for {user}: ")
        if len(password) < 8 or (not from_env and password != getpass.getpass("Again: ")):
            sys.exit("Passwords must match and be at least 8 characters")
        hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()
        lines.append(f"{user}:$2y${hashed[4:]}")
        print(f"Saved {user} to {PATH}")
    # write a temp file and swap it in, so the running app never reads a half-written file
    tmp = PATH.with_name(PATH.name + ".tmp")
    tmp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.replace(tmp, PATH)


if __name__ == "__main__":
    main()
