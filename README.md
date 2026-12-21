# Resume / CV Shortlist System: AI Resume Screening for HR

**An open-source, self-hosted AI resume screening and CV shortlisting tool.** Paste a job description, upload up to
20 CVs (PDF, DOCX or TXT), and get a **ranked shortlist with a percentage match score** for every candidate.
Each score comes with the evidence quoted from the CV, which must-haves are met or missing, years of relevant
experience, and the education check.

Built with **FastAPI + React**. Works with any **OpenAI-compatible LLM API** (NVIDIA NIM, OpenAI, Groq, OpenRouter,
…) or a **local model via Ollama** (e.g. `qwen2.5:14b`), so candidate data can stay on your own server.

> Keywords: resume screening, CV screening, applicant shortlisting, resume parser, resume ranking, job description
> matching, candidate scoring, HR tech, recruitment automation, ATS alternative, LLM, Ollama, FastAPI, React.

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
- **Choose where the AI runs** from the UI: a cloud API, a local GPU (Ollama on CUDA), or a free Google Colab GPU.
  Models and fallback models are set per provider.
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
    S --> L[LLM: cloud API<br/>or Ollama]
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
| Backend | Python 3.10+, FastAPI, Uvicorn, OpenAI Python SDK (any OpenAI-compatible endpoint), pypdf, python-docx, bcrypt |
| Frontend | React 18, Vite 5, docx-preview |
| AI models | NVIDIA NIM (e.g. `openai/gpt-oss-20b`, `z-ai/glm-5.3-flash`), or Ollama (`qwen2.5:14b`, `llama3.1:8b`, …) |
| Deployment | pm2, Ubuntu GPU server, or Google Colab (T4) as a model worker via a Cloudflare tunnel |

## Quick start

### 1. Backend

```bash
cd Backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # then set your provider, API key and models
python make_htpasswd.py admin      # create the login user (prompts for a password)
```

### 2. Frontend

```bash
cd Frontend
npm ci
npm run build                      # the backend serves Frontend/dist
```

### 3. Run

```bash
cd Backend
uvicorn app.main:app --host 0.0.0.0 --port 8400
```

Open <http://localhost:8400> and log in.

For frontend development with hot reload, run `npm run dev` in `Frontend/` and open <http://localhost:5173>.
It proxies `/api` to the backend on port 8400.

## Configuration

All settings live in `Backend/.env`; [`Backend/.env.example`](Backend/.env.example) documents every option.
The main ones:

| Setting | Purpose |
|---|---|
| `LLM_PROVIDERS` | Providers offered in the UI, e.g. `NVIDIA,OLLAMA`. Each one has `{NAME}_BASE_URL`, `{NAME}_API_KEY`, `{NAME}_MODELS` and `{NAME}_FALLBACK_MODEL`. |
| `LLM_DEFAULT_PROVIDER`, `LLM_DEFAULT_MODEL` | What's selected by default. |
| `OLLAMA_TARGET` | `local` (Ollama on this machine) or `colab` (the Colab worker). |
| `MAX_RESUMES`, `MAX_FILE_MB` | Limits per screening run. |
| `HTPASSWD_FILE` | Login users file. If it's missing, every request is refused. Empty turns login off (local development only). |
| `SAVE_SCREENINGS` | Keep each finished shortlist as JSON in `logs/screenings/`. This contains candidates' personal data. |

Any OpenAI-compatible API works: add a provider name to `LLM_PROVIDERS` and set its `_BASE_URL`, `_API_KEY` and
`_MODELS`.

## Deployment

- **Linux server with pm2**: [`ecosystem.config.js`](ecosystem.config.js) runs the app on port 8400:
  `pm2 start ecosystem.config.js`. Login setup and user management: [`DEPLOY_LOGIN.txt`](DEPLOY_LOGIN.txt).
- **GPU server running a local model** (no data leaves the server): [`server/README.md`](server/README.md) sets up
  Ollama with `qwen2.5:14b`, a 16k context and a GPU memory cap.
- **Free GPU on Google Colab**: [`colab/README.md`](colab/README.md). The app runs on your PC; the notebook runs
  the model on a T4 and gives it a Cloudflare link.

Basic Auth sends the password with every request: put the app behind HTTPS (nginx or Caddy) in production.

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

End-to-end and batch tests against a running app (sample JD + 10 synthetic CVs with expected outcomes) are in
[`colab/tests/`](colab/tests/).

## Project structure

```
Backend/
  app/
    main.py            FastAPI app: API routes, streaming screening, static frontend
    llm.py             Prompts, LLM calls, scoring and rule checks
    parsers.py         PDF / DOCX / TXT text extraction
    auth.py            Basic Auth (.htpasswd, bcrypt), rate limiting
    config.py          Providers and settings from .env
  make_htpasswd.py     Add, change or remove login users
  tests/               Unit tests
Frontend/
  src/
    App.jsx            Main screen: JD, review, upload, results
    components/        JdInput, JdSummary, ResumeUpload, Results, ResumeViewer, ModelSelect
    export.js          CSV export
colab/                 Colab model-worker notebook and test scripts
server/                GPU server setup for Ollama
ecosystem.config.js    pm2 config
```

## Privacy

CVs contain personal data. With a local model (Ollama on your own server), no CV text leaves your
infrastructure. With a cloud API, CV text is sent to that provider. Saved shortlists (`SAVE_SCREENINGS`) and logs
stay in `Backend/logs/`, which is git-ignored.

## Contributing

Issues and pull requests are welcome. Ideas: more file formats, more languages, a database for saved jobs,
an email intake workflow.

If this project helps you, please give it a ⭐ so other people can find it.

## License

[MIT](LICENSE)
