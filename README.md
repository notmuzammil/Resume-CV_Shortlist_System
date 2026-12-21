# Resume / CV Shortlist System: AI Resume Screening for HR

**An open-source, self-hosted AI resume screening and CV shortlisting tool.** Paste a job description, upload up to
20 CVs (PDF, DOCX or TXT), and get a **ranked shortlist with a percentage match score** for every candidate.
Each score comes with the evidence quoted from the CV, which must-haves are met or missing, years of relevant
experience, and the education check.

Built with **FastAPI + React**. The AI can run **for free on Google Colab's GPU**, on **your own PC or server with
Ollama** (candidate data never leaves your machine), or through any **OpenAI-compatible cloud API**.

[![Open the model worker in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/notmuzammil/Resume-CV_Shortlist_System/blob/main/colab/Colab_Model_Worker.ipynb)

> Keywords: resume screening, CV screening, applicant shortlisting, resume parser, resume ranking, job description
> matching, candidate scoring, HR tech, recruitment automation, ATS alternative, local LLM, Ollama, Google Colab,
> FastAPI, React.

**Contents:** [Features](#features) · [How it works](#how-it-works) · [Installation](#installation) ·
[Choose where the AI runs](#choose-where-the-ai-runs) · [Using the app](#using-the-app) ·
[Configuration](#configuration) · [Deployment](#deployment) · [Troubleshooting](#troubleshooting) · [API](#api)

---

## Features

- **Job description analysis**: the AI reads the JD and proposes scoring weights (skills / experience /
  education / role fit), minimum and maximum years of experience, must-have requirements, deal-breakers and
  nice-to-haves. **HR reviews and edits them** before screening.
- **Bulk CV screening**: up to 20 resumes per run (configurable), PDF, DOCX and TXT. Results stream in live,
  one candidate at a time.
- **Percentage score + category** for each candidate:

  | Category | Rule |
  |---|---|
  | Highly Suitable | 78–100%, and not overqualified |
  | Suitable | 51–77% |
  | Moderate | 41–50%, or missing half the must-haves |
  | Not Suitable | 40% or under, or missing a deal-breaker |

- **Explainable results**: every must-have is marked met / missing with the evidence quoted from the CV, plus
  work history, relevant years of experience and an overqualification flag.
- **Deterministic checks on top of the AI**: degree completion dates, "Master's covers a minimum Bachelor's",
  expected / in-progress degrees, named technology stacks and accepted alternatives are verified in code, so the
  model can't invent qualifications.
- **Consistent scores**: `temperature=0` and a fixed seed, so the same CV and JD give the same result every run.
- **Side-by-side resume viewer**: see the original PDF/DOCX next to the AI's verdict.
- **Export the shortlist to CSV** (safe against CSV formula injection).
- **Switch the AI from the UI**: cloud API, local GPU or Colab GPU, with each one's status shown.
- **Login built in**: HTTP Basic Auth with bcrypt `.htpasswd` users, brute-force rate limiting, and a fail-closed
  default.
- **Prompt-injection guard**: CV and JD text is treated as data, so instructions hidden in a CV are ignored.

## How it works

```mermaid
flowchart LR
    JD[Job description] --> A["/api/analyze-jd"]
    A --> R[HR reviews weights,<br/>must-haves, deal-breakers]
    R --> S["/api/screen"]
    CVs[CVs: PDF / DOCX / TXT] --> P[Text extraction<br/>pypdf, python-docx]
    P --> S
    S --> L[LLM: Colab GPU,<br/>local Ollama or cloud API]
    L --> C[Rule checks:<br/>degrees, experience,<br/>deal-breakers]
    C --> O[Ranked shortlist<br/>% score + evidence]
    O --> E[CSV export]
```

1. **Analyse the JD**: the model returns weights and requirements as JSON. You edit them in the UI.
2. **Screen each CV**: text is extracted and sent with the reviewed requirements. The model rates skills,
   experience, education and fit, and quotes evidence for each must-have.
3. **Verify and score**: Python code normalises the answer (work history, relevant years, degree dates,
   deal-breakers), applies the weights and assigns the category.
4. **Rank**: candidates are sorted by score, highest first.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3.10+, FastAPI, Uvicorn, OpenAI Python SDK (talks to any OpenAI-compatible endpoint), pypdf, python-docx, bcrypt |
| Frontend | React 18, Vite 5, docx-preview |
| AI models | Ollama with `qwen2.5:14b` (recommended) or `qwen2.5:7b`, on Colab, a PC or a server; or any OpenAI-compatible cloud API |
| Deployment | pm2 on Linux, optional nginx/Caddy for HTTPS |

---

## Installation

### What you need

| | Version | Check with |
|---|---|---|
| Python | 3.10 or newer | `python --version` |
| Node.js | 18 or newer (only to build the frontend) | `node --version` |
| Git | any | `git --version` |
| An AI model | pick one in the [next section](#choose-where-the-ai-runs) | |

A GPU is **not** needed on your PC if you use the free Colab option or a cloud API.

### Step 1: Download the code

```bash
git clone https://github.com/notmuzammil/Resume-CV_Shortlist_System.git
cd Resume-CV_Shortlist_System
```

### Step 2: Install the backend

**Windows (PowerShell or Command Prompt):**

```bat
cd Backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

**Linux / macOS:**

```bash
cd Backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

### Step 3: Create a login

```bash
python make_htpasswd.py admin
```

It asks for a password (at least 8 characters). You use this username and password to open the app. Run it again
with another name to add more users, or with `--delete` to remove one.

> Only for trying it out on your own PC: setting `HTPASSWD_FILE=` (empty) in `Backend/.env` turns the login off.
> Never do this on a server.

### Step 4: Build the frontend

Open a second terminal in the project folder:

```bash
cd Frontend
npm ci
npm run build
```

This creates `Frontend/dist`, which the backend serves. You only need to do it once (and again after changing
frontend code).

### Step 5: Connect an AI model

Edit `Backend/.env` for one of the options in [Choose where the AI runs](#choose-where-the-ai-runs).

### Step 6: Start the app

From `Backend/`, with the virtual environment activated:

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8400
```

Open <http://localhost:8400> and log in. The AI method menu at the top right shows which model is connected (a
green dot means it's online).

---

## Choose where the AI runs

| Option | Cost | Needs | Privacy | Speed |
|---|---|---|---|---|
| **A. Google Colab** (free GPU) | Free | A Google account | CV text goes to your own Colab session | About 1 minute per CV, 2 at a time |
| **B. Ollama on your PC** | Free | NVIDIA GPU with 8 GB+ (12 GB+ for the 14b model) | Nothing leaves your PC | Good on a GPU; on a CPU, 10+ minutes per CV |
| **C. Ollama on a GPU server** | Server cost | Linux server with an NVIDIA GPU | Nothing leaves your server | Good, 2 CVs at a time |
| **D. Cloud API** | Pay per use (some have free tiers) | An API key | CV text is sent to the provider | Fastest |

All four can be set up at the same time; you then switch between them from the app's AI method menu.

### Option A: Free GPU on Google Colab (no GPU needed)

The app runs on your PC. Colab only runs the AI model (Ollama on a free **T4 GPU**) and gives it a public
Cloudflare link that your app connects to. The model is saved to your Google Drive, so it only downloads once.

**1. Start the model worker in Colab**

1. Click **[Open in Colab](https://colab.research.google.com/github/notmuzammil/Resume-CV_Shortlist_System/blob/main/colab/Colab_Model_Worker.ipynb)**
   (or upload `colab/Colab_Model_Worker.ipynb` at <https://colab.research.google.com>).
2. Menu **Runtime → Change runtime type → T4 GPU → Save** (once).
3. Menu **Runtime → Run all**. When asked, allow access to Google Drive. The notebook keeps the model in
   `MyDrive/resume_model_worker` (about 9 GB for `qwen2.5:14b`).
4. Wait. The first run takes about **10 minutes** (it downloads the model); later runs take **3–4 minutes**.
   You'll see these steps:

   ```
   >> Installing Ollama
   >> Copying the cached model from Drive
   >> Starting Ollama
   >> Downloading qwen2.5:14b (first time only) and saving it to Drive
   >> Loading the model onto the GPU
   >> Opening the Cloudflare link
   ================================================================
     WORKER READY. Put these lines in Backend/.env and restart the app:
       OLLAMA_TARGET=colab
       OLLAMA_COLAB_URL=https://something-random.trycloudflare.com
     Model: qwen2.5:14b
   ================================================================
   ```

**2. Connect the app to it**

Put these lines in `Backend/.env` (replace the existing ones with the same names), using the link the notebook
printed:

```ini
LLM_PROVIDERS=OLLAMA
LLM_DEFAULT_PROVIDER=ollama
LLM_DEFAULT_MODEL=qwen2.5:14b
OLLAMA_TARGET=colab
OLLAMA_COLAB_URL=https://something-random.trycloudflare.com
```

Restart the app (stop `uvicorn` with `Ctrl+C` and start it again). In the AI method menu pick **Ollama (Colab GPU)**.

**3. While you use it**

- **Keep the Colab tab open.** The notebook prints `worker running` every 10 minutes while it's alive.
- The link **changes every time** the worker starts: update `OLLAMA_COLAB_URL` and restart the app each time.
- The free tier stops after about 90 minutes idle or 12 hours in total. Just run it again.
- When you're done, stop the cell (■) or close the session.
- The Cloudflare link has no password: anyone who knows it can use the model while the worker runs. It's random,
  changes every run, and no CVs are stored on Colab.

**Change the model or settings:** the notebook's first code cell holds the settings:

```python
MODEL = "qwen2.5:14b"          # "qwen2.5:7b" is about twice as fast, less accurate
CONTEXT_LENGTH = 16384         # tokens per request: room for a long JD + a long CV
PARALLEL = 2                   # CVs evaluated at the same time
DRIVE_DIR = "/content/drive/MyDrive/resume_model_worker"   # model cache (~9 GB for 14b)
```

To change the notebook in the repo, edit `colab/worker_cell.py` (or `SETTINGS` in `colab/build_notebook.py`), then
run `python colab/build_notebook.py` to regenerate it.

### Option B: Ollama on your own PC

1. Install Ollama from <https://ollama.com/download> (Windows, macOS, Linux). It runs in the background on
   `http://127.0.0.1:11434`.
2. Download a model:

   ```bash
   ollama pull qwen2.5:14b     # ~9 GB, needs a GPU with 12 GB+ of memory
   # or
   ollama pull qwen2.5:7b      # ~5 GB, faster, fits an 8 GB GPU
   ```

3. Give Ollama room for a long JD plus a long CV (16k tokens; its default is smaller and can silently cut long
   CVs off). Set the environment variable `OLLAMA_CONTEXT_LENGTH=16384`, then restart Ollama:

   ```bash
   # Windows: run this, then quit Ollama from the system tray and start it again
   setx OLLAMA_CONTEXT_LENGTH 16384
   # Linux (Ollama as a service): add  Environment="OLLAMA_CONTEXT_LENGTH=16384"  with
   sudo systemctl edit ollama && sudo systemctl restart ollama
   # macOS
   launchctl setenv OLLAMA_CONTEXT_LENGTH 16384     # then restart the Ollama app
   ```

4. Check it runs on the GPU:

   ```bash
   ollama run qwen2.5:14b "Reply with OK"
   ollama ps                   # PROCESSOR should say 100% GPU, CONTEXT 16384
   ```

5. Put these lines in `Backend/.env`:

   ```ini
   LLM_PROVIDERS=OLLAMA
   LLM_DEFAULT_PROVIDER=ollama
   LLM_DEFAULT_MODEL=qwen2.5:14b
   OLLAMA_TARGET=local
   OLLAMA_LOCAL_HOST=http://127.0.0.1:11434
   OLLAMA_LOCAL_CONCURRENCY=1
   OLLAMA_LOCAL_TIMEOUT=300
   OLLAMA_CONTEXT_LENGTH=16384
   ```

6. Restart the app and pick **Ollama (local CUDA)** in the AI method menu.

`OLLAMA_MODELS` can stay empty: the app lists every model Ollama has. **No GPU?** It works on the CPU, but one CV
can take 10 minutes or more; set `OLLAMA_LOCAL_TIMEOUT=1200` and `OLLAMA_LOCAL_CONCURRENCY=1`, or use Colab.

### Option C: Ollama on a Linux GPU server

For running the app and the model together on one server, with Ollama tuned for 2 CVs at a time, a 16k context
and a cap of 70% GPU memory. Full guide: **[`server/README.md`](server/README.md)**. In short:

```bash
curl -fsSL https://ollama.com/install.sh | sh
sudo mkdir -p /etc/systemd/system/ollama.service.d
sudo cp server/ollama-override.conf /etc/systemd/system/ollama.service.d/override.conf
sudo systemctl daemon-reload && sudo systemctl restart ollama
ollama pull qwen2.5:14b
```

Then use the Option B settings in `Backend/.env` with `OLLAMA_LOCAL_CONCURRENCY=2` (it must equal
`OLLAMA_NUM_PARALLEL` in the override file), and start the app with pm2 (see [Deployment](#deployment)).

### Option D: A cloud API (OpenAI-compatible)

Any provider with an OpenAI-compatible API works: NVIDIA NIM (free key at <https://build.nvidia.com>), OpenAI,
Groq, OpenRouter, Together, and others. Each provider gets a name, used as a prefix:

```ini
LLM_PROVIDERS=NVIDIA
LLM_DEFAULT_PROVIDER=NVIDIA
LLM_DEFAULT_MODEL=<model id>
NVIDIA_LABEL=NVIDIA (cloud)
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
NVIDIA_API_KEY=<your key>
NVIDIA_MODELS=<model id>,<second model id>
NVIDIA_FALLBACK_MODEL=<second model id>
```

Use model IDs your account lists (for an OpenAI-compatible API: `GET <base url>/models`). Providers retire models
from time to time; if screening suddenly fails with a `410` or timeout in the log, choose another model.
`FALLBACK_MODEL` is tried automatically when the main model fails.

**Several AI options at once:** list them all, e.g. `LLM_PROVIDERS=NVIDIA,OLLAMA`, and fill in both blocks. With
both `OLLAMA_LOCAL_HOST` and `OLLAMA_COLAB_URL` set, the menu offers Local CUDA and Colab GPU, and
`OLLAMA_TARGET` decides which is selected first.

---

## Using the app

1. **Job and resumes**: upload or paste the job description, and drop up to 20 CVs. Click **Read job description**.
2. **Requirements**: check what the AI understood: weights, experience range, must-haves and deal-breakers. Edit
   anything that's wrong, then click **Shortlist 10 resumes** (the number of CVs you added).
3. **Shortlist**: candidates appear as they're screened, ranked by score. Click a candidate for the evidence, or
   **View resume** to see the original next to the verdict. **Export CSV** saves the table.

Want to try it without real CVs? Generate a sample job description and 10 made-up CVs with known expected results:

```bash
pip install reportlab
python colab/tests/make_testdata.py testdata
```

## Configuration

All settings live in `Backend/.env`; [`Backend/.env.example`](Backend/.env.example) explains every option. The
main ones:

| Setting | Purpose |
|---|---|
| `LLM_PROVIDERS` | AI providers offered in the UI, e.g. `OLLAMA` or `NVIDIA,OLLAMA`. |
| `LLM_DEFAULT_PROVIDER`, `LLM_DEFAULT_MODEL` | What's selected when the app opens. |
| `OLLAMA_TARGET` | `local` (Ollama on this machine) or `colab` (the Colab worker). |
| `OLLAMA_LOCAL_HOST`, `OLLAMA_COLAB_URL` | Where each Ollama runs. |
| `OLLAMA_*_CONCURRENCY`, `OLLAMA_*_TIMEOUT` | CVs screened at once, and seconds allowed per answer. |
| `MAX_RESUMES`, `MAX_FILE_MB` | Limits per screening run. |
| `HTPASSWD_FILE` | Login users file. If it's missing, every request is refused. |
| `SAVE_SCREENINGS` | Keep each finished shortlist as JSON in `logs/screenings/`. This contains candidates' personal data. |

## Deployment

**Linux server with pm2** ([`ecosystem.config.js`](ecosystem.config.js) runs the app on port 8400):

```bash
npm install -g pm2
source Backend/.venv/bin/activate        # so pm2 finds the venv's uvicorn
pm2 start ecosystem.config.js && pm2 save
pm2 logs Resume_Analyzer                 # follow the logs
```

Login setup and user management on a server: [`DEPLOY_LOGIN.txt`](DEPLOY_LOGIN.txt). Basic Auth sends the password
with every request, so **put the app behind HTTPS** (nginx or Caddy) before sharing the address, and use a
strong password.

**For frontend development**, run `npm run dev` in `Frontend/` and open <http://localhost:5173>. It hot-reloads
and sends `/api` calls to the backend on port 8400.

## Troubleshooting

| Problem | Fix |
|---|---|
| The AI method menu shows red / "Not reachable" | The model isn't running or the URL is wrong. Colab: is the notebook still running, and does `OLLAMA_COLAB_URL` match the latest link? Local: is Ollama running (`ollama ps`)? |
| "Set OLLAMA_COLAB_URL in Backend/.env" | Paste the link the Colab notebook printed, then restart the app. |
| Screening is very slow | The model is on the CPU. Check `ollama ps` says 100% GPU, use `qwen2.5:7b`, or switch to Colab. |
| Some CVs time out | Raise `OLLAMA_LOCAL_TIMEOUT` (or `OLLAMA_TIMEOUT`), and lower the concurrency to 1. |
| Colab: "No GPU" | Runtime → Change runtime type → T4 GPU, then Run all again. |
| Colab stopped mid-screening | The free session ended. Run the notebook again, update the link, restart the app, then use **Retry failed**. |
| Cloud API: `410` or model errors in the log | The provider retired that model. Set `*_MODELS` and `LLM_DEFAULT_MODEL` to a current one. |
| Every page says "Login required" | Create a user with `python make_htpasswd.py admin`. |
| "429 Too many failed logins" | 10 wrong passwords from one address in 15 minutes. Wait 15 minutes or restart the app. |
| The page is blank or 404 | Build the frontend: `cd Frontend && npm ci && npm run build`. |

Logs are in `Backend/logs/app.log`.

## API

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Providers, available models, defaults and limits. |
| `POST` | `/api/analyze-jd` | Form: `jd_text` or `jd_file`, `provider`, `model`. Returns weights, experience range, must-haves, deal-breakers and nice-to-haves. |
| `POST` | `/api/screen` | Form: `resumes[]`, the JD, the reviewed `jd_analysis` JSON, `provider`, `model`. Streams one JSON line per candidate (NDJSON). |

Every endpoint requires the Basic Auth login.

## Tests

```bash
cd Backend
python tests/test_parsers.py       # CV text extraction and cleaning
python tests/test_llm_rules.py     # scoring rules: degrees, experience, must-haves
```

End-to-end, batch and quality-check scripts (sample JD + 10 synthetic CVs with expected outcomes, a mock model,
extraction audit, grading a saved shortlist) are in [`colab/tests/`](colab/tests/); see
[`colab/README.md`](colab/README.md).

## Project structure

```
Backend/
  app/
    main.py            FastAPI app: API routes, streaming screening, static frontend
    llm.py             Prompts, LLM calls, scoring and rule checks
    parsers.py         PDF / DOCX / TXT text extraction
    auth.py            Basic Auth (.htpasswd, bcrypt), rate limiting
    config.py          AI providers and settings from .env
  make_htpasswd.py     Add, change or remove login users
  tests/               Unit tests
Frontend/
  src/
    App.jsx            The three steps: job and resumes, requirements, shortlist
    components/        JdInput, JdSummary, ResumeUpload, Results, ResumeViewer, ModelSelect
    export.js          CSV export
colab/
  Colab_Model_Worker.ipynb   The Colab notebook (generated)
  worker_cell.py             Its code: Ollama + model cache on Drive + Cloudflare link
  build_notebook.py          Regenerates the notebook
  tests/                     Test data, mock model, end-to-end and batch tests
server/
  README.md                  GPU server setup
  ollama-override.conf       Tuned Ollama settings (systemd)
ecosystem.config.js          pm2 config
```

## Privacy

CVs contain personal data. With Ollama on your own PC or server, no CV text leaves your infrastructure. With Colab,
CV text goes to your own Colab session through the Cloudflare link. With a cloud API, CV text is sent to that
provider. Saved shortlists (`SAVE_SCREENINGS`) and logs stay in `Backend/logs/`, which is git-ignored.

## Contributing

Issues and pull requests are welcome. Ideas: more file formats, more languages, a database for saved jobs,
an email intake workflow.

If this project helps you, please give it a ⭐ so other people can find it.

## License

[MIT](LICENSE)
