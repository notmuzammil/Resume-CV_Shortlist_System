"""Builds the one-click Colab notebook from this source tree.

Usage (from anywhere):
    python colab/build_notebook.py                  # writes colab/Resume_Shortlister_Colab.ipynb
    python colab/build_notebook.py --build-frontend # runs npm ci + npm run build in Frontend/ first
    python colab/build_notebook.py --with-test      # also writes ..._TEST.ipynb with a 10-CV test cell

Workflow after any change: edit Backend/ or Frontend/src/ (use --build-frontend if you touched the
frontend) or colab/setup_cell.py, run this script, then upload the new .ipynb to Colab
(File > Upload notebook) and choose Runtime > Run all. Never edit the .ipynb by hand.

The notebook carries the app inside it (Backend/app, make_htpasswd.py, requirements.txt and
Frontend/dist, packed as tar.xz + base64). Backend/.env, .htpasswd and logs are never included.
"""
import argparse
import base64
import io
import json
import py_compile
import subprocess
import sys
import tarfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PACKED = ["Backend/app", "Backend/make_htpasswd.py", "Backend/requirements.txt", "Frontend/dist"]
NEVER = {".env", ".htpasswd"}

SETTINGS = '''# Settings: change if you like, then Runtime > Run all
MODEL = "qwen2.5:14b"      # best quality that fits the free T4 GPU. "qwen2.5:7b" is about twice as fast
LOGIN_USER = "admin"
LOGIN_PASSWORD = ""         # leave empty to get a new random password each run
CONTEXT_LENGTH = 16384      # tokens per request: room for a long JD + long CV
PARALLEL = 2                # CVs evaluated at the same time
'''

INTRO = (
    "# Resume Shortlister on Colab\n\n"
    "1. Menu **Runtime > Change runtime type > T4 GPU** (once).\n"
    "2. Menu **Runtime > Run all**.\n"
    "3. After 5-8 minutes the setup cell prints a **trycloudflare.com link, username and password**. "
    "Open the link, log in, upload the JD and up to 20 CVs.\n\n"
    "Keep this tab open while you use the app. Free Colab sessions end after about 90 minutes idle "
    "(or 12 hours); just Run all again for a new link."
)

TEST_INTRO = (
    "## Test: 10 sample CVs\n\n"
    "The next cell makes a sample Senior Accountant JD and 10 CVs, screens them through the public link "
    "and prints the shortlist next to the expected category for each CV. It takes about 5-10 minutes. "
    "At the end it sends 11 wrong passwords to check the login lock-out, so the Colab machine itself is "
    "locked out of the link for 15 minutes afterwards (your own browser is not)."
)


def _skip(info: tarfile.TarInfo):
    name = Path(info.name).name
    if "__pycache__" in info.name or name in NEVER or name.startswith(".env") or name.endswith((".pyc", ".log", ".tmp")):
        return None
    if "/logs" in info.name:
        return None
    info.uid = info.gid = 0
    info.uname = info.gname = ""
    return info


def pack() -> str:
    missing = [p for p in PACKED if not (ROOT / p).exists()]
    if missing:
        sys.exit(f"Missing {missing}. For Frontend/dist run with --build-frontend.")
    for source in (ROOT / "Backend").rglob("*.py"):
        if ".venv" not in source.parts:
            py_compile.compile(str(source), doraise=True, cfile=str(HERE / ".compile-check.pyc"))
    (HERE / ".compile-check.pyc").unlink(missing_ok=True)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:xz", preset=9) as tar:
        for rel in PACKED:
            tar.add(ROOT / rel, arcname=rel, filter=_skip)
    with tarfile.open(fileobj=io.BytesIO(buf.getvalue()), mode="r:xz") as tar:
        names = tar.getnames()
    leaked = [n for n in names if Path(n).name in NEVER or Path(n).name.startswith(".env")]
    if leaked:
        sys.exit(f"Refusing to build: secrets would be packed: {leaked}")
    print(f"Packed {len([n for n in names if '.' in Path(n).name])} files ({len(buf.getvalue()) // 1024} KB compressed)")
    return base64.b64encode(buf.getvalue()).decode()


def test_cell() -> str:
    gen = (HERE / "tests" / "make_testdata.py").read_text(encoding="utf-8")
    e2e = (HERE / "tests" / "e2e.py").read_text(encoding="utf-8")
    return f'''# TEST ONLY (skip this cell for normal use): sample JD + 10 CVs, screened through the public Cloudflare link
import subprocess, sys
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "reportlab", "httpx"], check=True)
open("/content/make_testdata.py", "w").write({gen!r})
open("/content/e2e.py", "w").write({e2e!r})
subprocess.run([sys.executable, "/content/make_testdata.py", "/content/testdata"], check=True, stdout=subprocess.DEVNULL)
p = subprocess.Popen([sys.executable, "-u", "/content/e2e.py", url, LOGIN_USER, password, "/content/testdata",
                      "/content/last_results.json"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
for line in p.stdout:
    print(line, end="")
p.wait()
print("\\nFull results: /content/last_results.json (Files panel on the left > download)")
'''


def cell(kind: str, source: str, **metadata) -> dict:
    c = {"cell_type": kind, "metadata": metadata, "source": source.splitlines(keepends=True)}
    if kind == "code":
        c.update(execution_count=None, outputs=[])
    return c


def notebook(bundle: str, with_test: bool) -> dict:
    cells = [
        cell("markdown", INTRO),
        cell("code", SETTINGS),
        cell("code", "# App code (packed by colab/build_notebook.py, do not edit)\nAPP_BUNDLE = " + json.dumps(bundle), cellView="form"),
        cell("code", (HERE / "setup_cell.py").read_text(encoding="utf-8")),
    ]
    if with_test:
        cells += [cell("markdown", TEST_INTRO), cell("code", test_cell())]
    return {
        "nbformat": 4, "nbformat_minor": 0, "cells": cells,
        "metadata": {"accelerator": "GPU", "colab": {"provenance": [], "gpuType": "T4"},
                     "kernelspec": {"name": "python3", "display_name": "Python 3"}},
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build-frontend", action="store_true", help="run npm ci + npm run build in Frontend/ first")
    ap.add_argument("--with-test", action="store_true", help="also write a _TEST notebook with the 10-CV test cell")
    ap.add_argument("--out", type=Path, default=HERE / "Resume_Shortlister_Colab.ipynb")
    args = ap.parse_args()

    if args.build_frontend:
        npm = "npm.cmd" if sys.platform == "win32" else "npm"
        frontend = ROOT / "Frontend"
        install = "ci" if (frontend / "package-lock.json").exists() else "install"
        subprocess.run([npm, install, "--no-audit", "--no-fund"], cwd=frontend, check=True)
        subprocess.run([npm, "run", "build"], cwd=frontend, check=True)

    bundle = pack()
    outputs = [(args.out, False)]
    if args.with_test:
        outputs.append((args.out.with_name(args.out.stem + "_TEST.ipynb"), True))
    for path, with_test in outputs:
        path.write_text(json.dumps(notebook(bundle, with_test), indent=1), encoding="utf-8")
        print(f"Wrote {path} ({path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
