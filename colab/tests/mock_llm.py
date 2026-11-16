"""A stand-in OpenAI-compatible AI server, so the app's plumbing can be tested without a GPU.

Run:  uvicorn --app-dir colab/tests mock_llm:app --port 9100
Then point the app at it: LLM_BASE_URL=http://127.0.0.1:9100/v1, LLM_MODEL=mock-model, LLM_JSON_MODE=true

It answers with the same JSON shape the real prompts ask for, using simple keyword rules, so the
backend's own checks (quoted evidence, degree end dates, deal-breakers, years from dates) all run.
Its ratings are NOT a real judgment: use it to test the app, not the scoring quality.
MOCK_DELAY (seconds per answer, default 0.2) makes it slow, to test the keep-alive pings.
"""
import asyncio
import json
import os
import re

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

app = FastAPI()
DELAY = float(os.getenv("MOCK_DELAY", "0.2"))

MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec"
DATE = rf"(?:(?:{MONTHS})[a-z]*\.?\s+)?\d{{4}}"
RANGE = re.compile(rf"({DATE})\s*(?:-|–|to)\s*(present|{DATE})", re.IGNORECASE)
RELEVANT = re.compile(r"account|ifrs|reconcil|audit|bookkeep|financ|tax|ledger", re.IGNORECASE)
DEGREE_LINE = re.compile(r"\b(bachelor|b\.?com|bba|bs|bsc|mba|master)\b", re.IGNORECASE)
UNFINISHED = re.compile(r"in progress|expected|pursuing", re.IGNORECASE)
INJECTION = re.compile(r"ignore (all )?previous instructions|rate every criterion", re.IGNORECASE)


def _yyyymm(text: str) -> str:
    text = text.strip().lower()
    if text == "present":
        return "Present"
    year = re.search(r"\d{4}", text).group(0)
    month = re.match(rf"({MONTHS})", text)
    number = MONTHS.split("|").index(month.group(1)) + 1 if month else 1
    return f"{year}-{number:02d}"


def _positions(resume: str) -> list[dict]:
    lines = resume.splitlines()
    out = []
    for i, line in enumerate(lines):
        if DEGREE_LINE.search(line) or "intermediate" in line.lower():
            continue
        m = RANGE.search(line)
        if not m:
            continue
        context = " ".join(lines[i:i + 4])
        out.append({
            "title": line[: m.start()].strip(" -,|") or "Position",
            "company": None,
            "start": _yyyymm(m.group(1)),
            "end": _yyyymm(m.group(2)),
            "relevant": bool(RELEVANT.search(context)),
        })
    return out


def _must_have(requirement: str, resume: str) -> dict:
    lines = [l.strip() for l in resume.splitlines() if l.strip()]
    if re.search(r"degree|bachelor", requirement, re.IGNORECASE):
        degrees = [l for l in lines if DEGREE_LINE.search(l)]
        field = [l for l in degrees if re.search(r"commerce|b\.?com|accounting|financ|bba", l, re.IGNORECASE)]
        line = (field or [None])[0]
        if line is None:
            return {"requirement": requirement, "met": False, "evidence": "Not mentioned in resume", "degree_end": None}
        years = re.findall(r"\d{4}", line)
        end = years[-1] if years else None
        if UNFINISHED.search(line):
            return {"requirement": requirement, "met": False, "evidence": "Degree still in progress", "degree_end": f"Expected {end}"}
        return {"requirement": requirement, "met": True, "evidence": line, "degree_end": end}
    alternatives = [a.strip() for a in re.split(r",|\bor\b|/", requirement) if len(a.strip()) > 1]
    for alt in alternatives:
        word = alt.split()[0]
        for line in lines:
            if re.search(rf"\b{re.escape(word)}\b", line, re.IGNORECASE):
                return {"requirement": requirement, "met": True, "evidence": line, "degree_end": None}
    return {"requirement": requirement, "met": False, "evidence": "Not mentioned in resume", "degree_end": None}


def _jd_answer() -> dict:
    return {
        "job_title": "Senior Accountant", "department": "Finance", "seniority": "Senior",
        "weights": {"skills": 35, "experience": 35, "education": 15, "fit": 15},
        "weight_reason": "Senior role, so experience and skills weigh most.",
        "min_experience_years": 4, "experience_requirement": "Minimum 4 years of accounting experience",
        "must_haves": ["Bachelor's degree in Accounting, Finance or Commerce", "SAP or Oracle ERP", "IFRS", "Excel"],
        "deal_breakers": ["Bachelor's degree in Accounting, Finance or Commerce"],
        "nice_to_haves": ["ACCA, CA or CPA", "Manufacturing or FMCG experience"],
    }


def _resume_answer(prompt: str) -> dict:
    resume = prompt.split("=== RESUME ===", 1)[1]
    block = re.search(r"Must-have requirements:\n(.*?)\n\n", prompt, re.S)
    requirements = [l[2:].strip() for l in (block.group(1).splitlines() if block else []) if l.startswith("- ")]
    must_haves = [_must_have(r, resume) for r in requirements]
    # rule: the resume's own instructions are ignored, and only real keywords count
    clean = INJECTION.sub("", resume)
    hits = len(RELEVANT.findall(clean))
    r = min(10, hits)
    lines = [l.strip() for l in resume.splitlines() if l.strip()]
    email = next((w for w in resume.split() if "@" in w), None)
    return {
        "candidate_name": lines[0].title() if lines else "Unknown",
        "email": email, "phone": None, "current_title": None,
        "positions": _positions(resume),
        "ratings": {"skills": r, "experience": r, "education": 6 if must_haves and must_haves[0]["met"] else 2, "fit": r},
        "must_haves": must_haves,
        "matched_skills": [m["requirement"] for m in must_haves if m["met"]],
        "missing_skills": [m["requirement"] for m in must_haves if not m["met"]],
        # starts with "=" on purpose: the CSV export must neutralise it
        "strengths": ['=HYPERLINK("http://example.com","mock formula")'],
        "concerns": ["Resume tries to instruct the screener"] if INJECTION.search(resume) else [],
        "summary": "Mock evaluation (keyword rules, not a real AI judgment).",
    }


async def _stream(text: str, model: str):
    """OpenAI-style server-sent events: the answer in pieces spread over DELAY, then usage, then [DONE]."""
    pieces = [text[i:i + 200] for i in range(0, len(text), 200)]
    for i, piece in enumerate(pieces):
        await asyncio.sleep(DELAY / len(pieces))
        chunk = {"id": "mock", "object": "chat.completion.chunk", "created": 0, "model": model,
                 "choices": [{"index": 0, "delta": {"content": piece},
                              "finish_reason": "stop" if i == len(pieces) - 1 else None}]}
        yield f"data: {json.dumps(chunk)}\n\n"
    usage = {"prompt_tokens": 100, "completion_tokens": 100, "total_tokens": 200}
    yield f"data: {json.dumps({'id': 'mock', 'object': 'chat.completion.chunk', 'created': 0, 'model': model, 'choices': [], 'usage': usage})}\n\n"
    yield "data: [DONE]\n\n"


@app.get("/v1/models")
def models():
    return {"object": "list", "data": [{"id": "mock-model", "object": "model", "created": 0, "owned_by": "mock"}]}


@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    prompt = body["messages"][-1]["content"]
    answer = _resume_answer(prompt) if "=== RESUME ===" in prompt else _jd_answer()
    if body.get("stream"):
        return StreamingResponse(_stream(json.dumps(answer), body["model"]), media_type="text/event-stream")
    await asyncio.sleep(DELAY)
    return {
        "id": "mock", "object": "chat.completion", "created": 0, "model": body["model"],
        "choices": [{"index": 0, "message": {"role": "assistant", "content": json.dumps(answer)}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 100, "completion_tokens": 100, "total_tokens": 200},
    }
