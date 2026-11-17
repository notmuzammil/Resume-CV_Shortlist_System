# Colab model worker

The app runs on your PC. Colab only runs the AI model (Ollama on a free T4 GPU) and gives it a public
Cloudflare link. The model is cached on your Google Drive (`MyDrive/resume_model_worker`, about 9 GB for
`qwen2.5:14b`), so it downloads only the first time.

## Each time you want to use it

1. Open `Colab_Model_Worker.ipynb` in Colab (first time: colab.research.google.com > Upload notebook;
   after that it is in your Drive under *Colab Notebooks*).
2. **Runtime > Change runtime type > T4 GPU** (once), then **Runtime > Run all**. Allow Drive access.
3. When it prints `WORKER READY`, copy its two lines into `Backend/.env`:

       OLLAMA_TARGET=colab
       OLLAMA_COLAB_URL=https://xxxx.trycloudflare.com

4. Restart the app. In the app, pick **Colab GPU** under *AI method*.

The link changes every time the worker starts, and stops working when the Colab session ends (free tier:
about 90 minutes idle, 12 hours max). Keep the Colab tab open while you screen CVs.

## Choosing where the model runs

| AI method in the UI | Comes from Backend/.env |
|---|---|
| Cloud API | a provider with `_BASE_URL` + `_API_KEY` (e.g. `NVIDIA_...`) |
| Local CUDA | `OLLAMA_TARGET=local` + `OLLAMA_LOCAL_HOST` (Ollama on this PC) |
| Colab GPU | `OLLAMA_TARGET=colab` + `OLLAMA_COLAB_URL` (this worker) |

Answers from the Colab worker are streamed (`OLLAMA_STREAM`, on by default for colab), because Cloudflare
closes a request that sends nothing back for 100 seconds.

## Security note

The Cloudflare link has no password: anyone who knows it can use the model while the worker runs.
The link is random and changes every run; no CVs are stored on Colab. Stop the cell when you are done.

## Changing the notebook

Edit `worker_cell.py` (or `SETTINGS` in `build_notebook.py`), then `python colab/build_notebook.py`.

## Tests

`tests/make_testdata.py` writes a sample JD + 10 CVs; `tests/mock_llm.py` is a stand-in model (keyword rules,
not real judgments); `tests/e2e.py` checks login, path traversal, pings, the rate limit and screens every CV
through the running app, printing each CV's category next to the expected one:

    python colab/tests/make_testdata.py testdata
    python colab/tests/e2e.py http://127.0.0.1:8400 admin <password> testdata --provider=ollama

The rate-limit check runs last and locks 127.0.0.1 out for 15 minutes (restart the app, or `--no-ratelimit`).

## Checking quality on real CVs

- `python colab/tests/audit_extraction.py <cv folder>` (needs `pip install pymupdf`, audit only): compares the
  app's text with a second PDF reader and lists any word the app would miss, scanned pages and hidden links.
- `python colab/tests/screen_batch.py <jd file> <cv folder> --start-app` screens a folder through the app and saves
  the JD analysis, every result, a CSV and a summary in `test_results/` (gitignored: it holds personal data).
- Every shortlist made in the app is also saved to `Backend/logs/screenings/` (set `SAVE_SCREENINGS=false` to stop).
- `python colab/tests/check_expected.py <screening.json> <expected.json>` grades a saved shortlist against the
  outcomes you expect (categories, deal-breakers, overqualified flag, rank, named must-haves).
- Unit tests for the rules: `cd Backend && python tests/test_llm_rules.py && python tests/test_parsers.py`.
