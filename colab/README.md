# Colab notebook

`Resume_Shortlister_Colab.ipynb` runs the whole app on a free Colab T4 GPU. It installs Ollama,
downloads the model (default `qwen2.5:14b`), starts the app behind the username/password login, and
prints a public `https://….trycloudflare.com` link.

1. colab.research.google.com > **File > Upload notebook** > pick the `.ipynb`.
2. **Runtime > Change runtime type > T4 GPU**.
3. **Runtime > Run all**. About 5-8 minutes the first time (mostly the ~9 GB model download).
4. The setup cell ends with `READY  Open: https://….trycloudflare.com`, the username and the password.

The link only works while the Colab session is alive (free tier: about 90 minutes idle, 12 hours max).
Run all again for a new link and password (set `LOGIN_PASSWORD` in the first cell to keep one).

`Resume_Shortlister_Colab_TEST.ipynb` is the same notebook plus a last cell that screens 10 sample CVs
through the public link and prints the shortlist next to the expected category for each.

## Changing things

| You changed | Then run |
|---|---|
| `Backend/...` or `colab/setup_cell.py` | `python colab/build_notebook.py` |
| `Frontend/src/...` | `python colab/build_notebook.py --build-frontend` |
| want the 10-CV test notebook too | add `--with-test` |

The notebook is generated: never edit the `.ipynb` by hand, edit the source and rebuild.
`.env`, `.htpasswd` and logs are never packed (the build stops if one would be).

## Testing without a GPU

`tests/mock_llm.py` is a stand-in AI server (keyword rules, not real judgments), and `tests/e2e.py`
checks login, the path-traversal fix, keep-alive pings, screening of every CV and the login rate limit.
From the project folder, in three terminals:

    python colab/tests/make_testdata.py testdata
    python -m uvicorn --app-dir colab/tests mock_llm:app --port 9100

    # Backend/.env needs: LLM_BASE_URL=http://127.0.0.1:9100/v1  LLM_MODEL=mock-model  LLM_JSON_MODE=true
    cd Backend && python -m uvicorn app.main:app --port 8400

    python colab/tests/e2e.py http://127.0.0.1:8400 admin <password> testdata

The rate-limit check runs last and locks 127.0.0.1 out for 15 minutes; restart the app to clear it,
or pass `--no-ratelimit`.
