"""Writes colab/Colab_Model_Worker.ipynb from colab/worker_cell.py.

    python colab/build_notebook.py

Edit worker_cell.py (or SETTINGS below), never the .ipynb, then run this again.
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

SETTINGS = '''# Settings
MODEL = "qwen2.5:14b"          # "qwen2.5:7b" is about twice as fast, less accurate
CONTEXT_LENGTH = 16384         # tokens per request: room for a long JD + a long CV
PARALLEL = 2                   # CVs evaluated at the same time
DRIVE_DIR = "/content/drive/MyDrive/resume_model_worker"   # model cache (~9 GB for 14b)
'''

INTRO = (
    "# Resume Shortlister: model worker\n\n"
    "Runs the AI model on the Colab GPU and gives it a public link. The app itself runs on your PC.\n\n"
    "1. **Runtime > Change runtime type > T4 GPU** (once).\n"
    "2. **Runtime > Run all**, and allow Google Drive access (the model is cached there).\n"
    "3. Copy the two lines it prints into `Backend/.env` and restart the app.\n\n"
    "First run: about 10 minutes (model download). Later runs: about 3-4 minutes."
)


def cell(kind: str, source: str) -> dict:
    c = {"cell_type": kind, "metadata": {}, "source": source.splitlines(keepends=True)}
    if kind == "code":
        c.update(execution_count=None, outputs=[])
    return c


def main() -> None:
    nb = {
        "nbformat": 4, "nbformat_minor": 0,
        "cells": [cell("markdown", INTRO), cell("code", SETTINGS), cell("code", (HERE / "worker_cell.py").read_text(encoding="utf-8"))],
        "metadata": {"accelerator": "GPU", "colab": {"provenance": [], "gpuType": "T4"},
                     "kernelspec": {"name": "python3", "display_name": "Python 3"}},
    }
    out = HERE / "Colab_Model_Worker.ipynb"
    out.write_text(json.dumps(nb, indent=1), encoding="utf-8")
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
