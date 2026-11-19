import asyncio
import json
import logging
import time
import os
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from . import config
from .auth import BasicAuthMiddleware, HtpasswdFile
from .llm import (
    MAX_JD_CHARS, MAX_RESUME_CHARS, analyze_jd, available_models, clean_jd_analysis, evaluate_resume, resolve_model,
)
from .logging_setup import RequestLogMiddleware, request_id, setup_logging
from .parsers import ParseError, extract_text

setup_logging()
logger = logging.getLogger("app.main")
logger.info("Starting: default provider=%s model=%s log_level=%s", config.DEFAULT_PROVIDER or "none", config.DEFAULT_MODEL or "first listed", config.LOG_LEVEL)
for p in config.PROVIDERS.values():
    logger.info(
        "Provider %s (%s): base_url=%s models=%s fallback=%s concurrency=%d timeout=%ds key=%s stream=%s",
        p.id, p.label, p.base_url, ",".join(p.models) or "asked from the server", p.fallback_model or "none",
        p.concurrency, p.timeout, "set" if p.api_key else "none", p.stream,
    )
for p in config.UNAVAILABLE_PROVIDERS:
    logger.warning("Provider %s is not set up: %s", p["label"], p["reason"])
if not config.llm_configured():
    logger.error("No AI provider is configured: set LLM_PROVIDERS and each provider's settings in Backend/.env")

# While the model works, /api/screen sends {"type":"ping"} this often, so proxies such as the
# Cloudflare tunnel do not close a connection that has been quiet for too long.
PING_SECONDS = config.PING_SECONDS
LLM_NOT_CONFIGURED = "No AI model is configured. Set LLM_PROVIDERS and the provider settings in Backend/.env and restart the server."

app = FastAPI(title="Resume Shortlisting API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)
if config.HTPASSWD_FILE:
    # added before RequestLogMiddleware so refused requests are still logged
    app.add_middleware(BasicAuthMiddleware, htpasswd=HtpasswdFile(config.HTPASSWD_FILE))
    logger.info("Login required: users are read from %s", config.HTPASSWD_FILE)
else:
    logger.warning("HTPASSWD_FILE is empty: the app is open to anyone who can reach it")
app.add_middleware(RequestLogMiddleware)
@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "llm_configured": config.llm_configured(),
        "providers": await available_models(),
        "default": {"provider": config.DEFAULT_PROVIDER, "model": config.DEFAULT_MODEL},
        "max_resumes": config.MAX_RESUMES,
    }
async def _choose_model(provider: str, model: str):
    if not config.llm_configured():
        raise HTTPException(500, LLM_NOT_CONFIGURED)
    try:
        chosen_provider, chosen_model = await resolve_model(provider, model)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except Exception as exc:
        logger.warning("Could not reach provider %s: %s", provider or config.DEFAULT_PROVIDER, exc)
        raise HTTPException(502, f"Could not reach the AI server for '{provider or config.DEFAULT_PROVIDER}'. Is it running?")
    logger.info("Using model %s on %s", chosen_model, chosen_provider.label)
    return chosen_provider, chosen_model
async def _read_upload(file: UploadFile) -> bytes:
    too_big = f"File is larger than {config.MAX_FILE_BYTES // (1024 * 1024)} MB."
    # reject before reading when the size is already known
    if file.size is not None and file.size > config.MAX_FILE_BYTES:
        raise ParseError(too_big)
    data = await file.read()
    if len(data) > config.MAX_FILE_BYTES:
        raise ParseError(too_big)
    return data


async def _extract(filename: str, data: bytes) -> str:
    # PDF/DOCX parsing is CPU-bound; a thread keeps one big file from freezing the app for everyone
    return await asyncio.to_thread(extract_text, filename, data)


_semaphores: dict[str, asyncio.Semaphore] = {}


def _semaphore(provider) -> asyncio.Semaphore:
    """One concurrency limit per AI provider, shared by every request, so two users at once cannot overload it."""
    if provider.id not in _semaphores:
        _semaphores[provider.id] = asyncio.Semaphore(provider.concurrency)
    return _semaphores[provider.id]
async def _read_jd(jd_text: str, jd_file: UploadFile | None) -> str:
    if jd_file is not None and jd_file.filename:
        try:
            jd = await _extract(jd_file.filename, await _read_upload(jd_file))
        except ParseError as exc:
            logger.warning("Could not read JD file %s: %s", jd_file.filename, exc)
            raise HTTPException(400, f"Job description: {exc}")
    else:
        jd = jd_text.strip()
    if len(jd) < 50:
        raise HTTPException(400, "Please provide a job description (upload a file or paste at least a few lines).")
    if len(jd) > MAX_JD_CHARS:
        logger.warning("JD is %d chars; only the first %d are used", len(jd), MAX_JD_CHARS)
    return jd
@app.post("/api/analyze-jd")
async def analyze_job_description(
    jd_text: str = Form(""),
    jd_file: UploadFile | None = File(None),
    provider: str = Form(""),
    model: str = Form(""),
):
    chosen_provider, chosen_model = await _choose_model(provider, model)
    jd = await _read_jd(jd_text, jd_file)
    logger.info("Analysing JD from %s (%d chars)", f"file {jd_file.filename}" if jd_file and jd_file.filename else "pasted text", len(jd))
    try:
        analysis = await analyze_jd(jd, chosen_provider, chosen_model)
    except Exception as exc:
        logger.exception("JD analysis failed")
        raise HTTPException(502, f"Could not analyse the job description: {exc}")
    _log_analysis(analysis)
    return analysis
@app.post("/api/screen")
async def screen(
    resumes: list[UploadFile] = File(...),
    jd_text: str = Form(""),
    jd_file: UploadFile | None = File(None),
    jd_analysis: str = Form(""),
    ids: str = Form(""),
    provider: str = Form(""),
    model: str = Form(""),
):
    try:
        previous_analysis = clean_jd_analysis(json.loads(jd_analysis)) if jd_analysis else None
        resume_ids = json.loads(ids) if ids else list(range(len(resumes)))
    except (json.JSONDecodeError, ValueError):
        logger.warning("Rejected screening request: invalid JD analysis or retry data")
        raise HTTPException(400, "Invalid job description analysis or retry data.")
    if len(resume_ids) != len(resumes):
        raise HTTPException(400, "Invalid retry data.")

    if len(resumes) > config.MAX_RESUMES:
        raise HTTPException(400, f"You can upload at most {config.MAX_RESUMES} resumes at a time.")

    chosen_provider, chosen_model = await _choose_model(provider, model)
    jd = await _read_jd(jd_text, jd_file)
    logger.info("Screening %d resume(s)%s", len(resumes), " (retry)" if ids else "")
    if previous_analysis:
        _log_analysis(previous_analysis, reviewed=True)

    items = []
    for resume_id, file in zip(resume_ids, resumes):
        item = {"id": resume_id,"file_name": file.filename, "text": None, "error": None}
        try:
            item["text"] = await _extract(file.filename or "", await _read_upload(file))
            logger.info("Read %s: %d chars", file.filename, len(item["text"]))
            if len(item["text"]) > MAX_RESUME_CHARS:
                logger.warning("%s is %d chars; only the first %d are evaluated", file.filename, len(item["text"]), MAX_RESUME_CHARS)
        except ParseError as exc:
            item["error"] = str(exc)
            logger.warning("Could not read %s: %s", file.filename, exc)
        items.append(item)

    semaphore = _semaphore(chosen_provider)
    async def run(item: dict, analysis: dict) -> dict:
        base = {"id": item["id"], "file_name": item["file_name"]}
        if item["text"]:
            # for the resume viewer: the text the AI read, and where it stopped reading a long resume
            base.update(resume_text=item["text"], resume_chars_read=min(len(item["text"]), MAX_RESUME_CHARS))
        if item["error"]:
            return {**base, "status": "error", "error": item["error"]}
        try:
            async with semaphore:
                start = time.perf_counter()
                evaluation = await evaluate_resume(jd, analysis, item["text"], chosen_provider, chosen_model)
            logger.info(
                "%s: score %d, %s in %.1fs%s%s", item["file_name"], evaluation["score"], evaluation["category"],
                time.perf_counter() - start,
                f", missing deal-breakers: {evaluation['failed_deal_breakers']}" if evaluation["failed_deal_breakers"] else "",
                f", to check: {evaluation['unverified_deal_breakers']}" if evaluation["unverified_deal_breakers"] else "",
            )
            return {**base, "status": "ok", **evaluation}
        except Exception as exc:
            logger.exception("Evaluation of %s failed", item["file_name"])
            return {**base, "status": "error", "error": f"AI evaluation failed: {exc}"}

    async def stream():
        start = time.perf_counter()
        yield _event("start", total=len(items), request_id=request_id.get())
        if previous_analysis:
            analysis = previous_analysis
        else:
            jd_task = asyncio.create_task(analyze_jd(jd, chosen_provider, chosen_model))
            try:
                while not jd_task.done():
                    await asyncio.wait({jd_task}, timeout=PING_SECONDS)
                    if not jd_task.done():
                        yield _event("ping")
                analysis = jd_task.result()
            except (asyncio.CancelledError, GeneratorExit):
                jd_task.cancel()
                raise
            except Exception as exc:
                logger.exception("JD analysis failed")
                yield _event("error", message=f"Could not analyse the job description: {exc}")
                return
            _log_analysis(analysis)
        yield _event("jd", data=analysis)

        tasks = [asyncio.create_task(run(item, analysis)) for item in items]
        results = []
        try:
            pending = set(tasks)
            while pending:
                done, pending = await asyncio.wait(pending, timeout=PING_SECONDS, return_when=asyncio.FIRST_COMPLETED)
                if not done:
                    yield _event("ping")
                for task in done:
                    results.append(task.result())
                    yield _event("result", data=results[-1])
            yield _event("done")
            failed = sum(r["status"] != "ok" for r in results)
            seconds = time.perf_counter() - start
            logger.info("Screening finished in %.0fs: %d ok, %d failed", seconds, len(results) - failed, failed)
            _save_screening(jd, analysis, results, chosen_provider, chosen_model, seconds, retry=bool(ids))
        except (asyncio.CancelledError, GeneratorExit):
            logger.warning("Browser disconnected after %d of %d results; stopping the rest", len(results), len(items))
            raise
        finally:
            for task in tasks:
                task.cancel()

    return StreamingResponse(stream(), media_type="application/x-ndjson")
def _save_screening(jd: str, analysis: dict, results: list[dict], provider, model: str, seconds: float, retry: bool) -> None:
    """Keeps every finished shortlist (JD, how the AI read it, every result) in LOG_DIR/screenings/ for review and tuning."""
    if not config.SAVE_SCREENINGS:
        return
    try:
        folder = config.LOG_DIR / "screenings"
        folder.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y-%m-%d_%H%M%S")
        # the resume text stays out of the saved file, as before: it only has to reach the browser
        order = sorted(({k: v for k, v in r.items() if k not in ("resume_text", "resume_chars_read")} for r in results),
                       key=lambda r: (r["status"] != "ok", -(r.get("score") or 0)))
        record = {
            "saved": stamp, "request_id": request_id.get(), "retry": retry, "seconds": round(seconds, 1),
            "provider": provider.label, "model": model, "job_title": analysis.get("job_title"),
            "jd_text": jd, "jd_analysis": analysis,
            "summary": [{"file": r["file_name"], "candidate": r.get("candidate_name"), "score": r.get("score"),
                         "category": r.get("category") if r["status"] == "ok" else "Error"} for r in order],
            "results": order,
        }
        path = folder / f"{stamp}_{request_id.get()}.json"
        path.write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8")
        logger.info("Saved this shortlist to %s", path)
    except Exception:
        logger.exception("Could not save the shortlist")


def _log_analysis(analysis: dict, reviewed: bool = False) -> None:
    logger.info(
        "%s JD: %r, weights %s, min years %s, must-haves %s, deal-breakers %s",
        "Reviewed" if reviewed else "Analysed", analysis["job_title"], analysis["weights"],
        analysis["min_experience_years"], analysis["must_haves"], analysis["deal_breakers"],
    )
def _event(event_type: str, **fields) -> str:
    return json.dumps({"type": event_type, **fields}) + "\n"

FRONTEND_DIST = os.path.realpath(os.path.join(os.path.dirname(__file__), "..", "..", "Frontend", "dist"))


def _dist_file(full_path: str) -> str | None:
    """The file under Frontend/dist that the URL path names, or None if it is not a file inside dist.

    The path is resolved first (symlinks, ../, absolute paths and other drives), so a request such as
    /..%2F..%2FBackend%2F.env or /%2Fetc%2Fpasswd can never reach a file outside the build folder.
    """
    if not full_path:
        return None
    file_path = os.path.realpath(os.path.join(FRONTEND_DIST, full_path))
    try:
        inside = os.path.commonpath([file_path, FRONTEND_DIST]) == FRONTEND_DIST
    except ValueError:  # Windows: a different drive, e.g. /C:/Windows/win.ini
        return None
    return file_path if inside and os.path.isfile(file_path) else None


if os.path.exists(FRONTEND_DIST):
    # Serve assets folder
    assets_dir = os.path.join(FRONTEND_DIST, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    # Catch-all to serve index.html for React SPA routing
    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        file_path = _dist_file(full_path)
        if file_path:
            return FileResponse(file_path)
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(404, "Not found")
        # index.html names the current build's asset files: never let a browser keep an old copy after an update
        return FileResponse(os.path.join(FRONTEND_DIST, "index.html"), headers={"Cache-Control": "no-cache"})
else:
    logger.warning("Frontend build not found at %s. Run 'npm run build' inside Frontend/", FRONTEND_DIST)
