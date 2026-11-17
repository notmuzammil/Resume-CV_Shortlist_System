"""Screens a folder of CVs against a JD through the app and saves everything for review and tuning.

Usage:
    python colab/tests/screen_batch.py JD_FILE CV_FOLDER [--start-app] [--url URL --user U --password P]
                                       [--provider ID] [--model NAME] [--out DIR] [--compare RUN_DIR]

--start-app  starts a private copy of the app (Backend/.env settings, a throwaway login, a free port), so the
             app you are using and Backend/.htpasswd are not touched. Otherwise give --url/--user/--password.
--compare    prints how each score moved against an earlier run folder.

Each run writes test_results/<date>_<time>_<jd>/ (gitignored, it holds candidates' personal data):
    jd_analysis.json   how the AI read the JD (weights, must-haves, deal-breakers)
    results.json       every CV's full evaluation, as the app returned it
    results.csv        one row per CV, ranked
    summary.md         readable shortlist, errors and timings
    run.json           settings, model, timings, ping count, errors
    cv_text/*.txt      the text the app extracted from each CV (check for unreadable/scanned files)
"""
import argparse
import csv
import datetime
import json
import os
import secrets
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "Backend"))
from app.parsers import ParseError, extract_text  # noqa: E402

CV_TYPES = {".pdf", ".docx", ".txt"}


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_app(out: Path):
    import bcrypt

    port, user, password = free_port(), "batch", secrets.token_urlsafe(12)
    hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()
    login = out / ".test.htpasswd"
    login.write_text(f"{user}:$2y${hashed[4:]}\n")
    env = {**os.environ, "HTPASSWD_FILE": str(login), "LOG_DIR": str(out / "app_logs"), "PYTHONDONTWRITEBYTECODE": "1"}
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)],
                            cwd=ROOT / "Backend", env=env, stdout=open(out / "app_stdout.log", "w"), stderr=subprocess.STDOUT)
    url = f"http://127.0.0.1:{port}"
    for _ in range(60):
        try:
            urllib.request.urlopen(url + "/api/health", timeout=2)
        except urllib.error.HTTPError:
            return proc, url, user, password  # 401 = up, login on
        except Exception:
            time.sleep(0.5)
    proc.kill()
    sys.exit(f"The app did not start, see {out / 'app_stdout.log'}")


def flat(r: dict, rank: int) -> dict:
    ok = r.get("status") == "ok"
    b = r.get("breakdown") or {}
    return {
        "rank": rank, "file": r["file_name"], "candidate": r.get("candidate_name"), "status": r.get("status"),
        "score_pct": r.get("score") if ok else None, "category": r.get("category") if ok else "Error",
        "skills": b.get("skills", {}).get("rating"), "experience": b.get("experience", {}).get("rating"),
        "education": b.get("education", {}).get("rating"), "fit": b.get("fit", {}).get("rating"),
        "relevant_years": r.get("relevant_experience_years"), "total_years": r.get("total_experience_years"),
        "missing_deal_breakers": "; ".join(r.get("failed_deal_breakers") or []),
        "deal_breakers_to_check": "; ".join(r.get("unverified_deal_breakers") or []),
        "missing_must_haves": "; ".join(r.get("failed_must_haves") or []),
        "current_title": r.get("current_title"), "summary": r.get("summary") or r.get("error"),
        "seconds": r.get("_seconds"),
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("jd", type=Path)
    ap.add_argument("cvs", type=Path)
    ap.add_argument("--start-app", action="store_true")
    ap.add_argument("--url"), ap.add_argument("--user"), ap.add_argument("--password")
    ap.add_argument("--provider", default=""), ap.add_argument("--model", default="")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--compare", type=Path)
    args = ap.parse_args()

    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M")
    # absolute: the app started by --start-app runs in Backend/ and reads the login file path from here
    out = (args.out or ROOT / "test_results" / f"{stamp}_{args.jd.stem}").resolve()
    (out / "cv_text").mkdir(parents=True, exist_ok=True)
    files = sorted(p for p in args.cvs.iterdir() if p.is_file() and p.suffix.lower() in CV_TYPES)
    jd_text = extract_text(args.jd.name, args.jd.read_bytes())

    # what the app will see in each CV (same parser), saved for review
    parse_problems = {}
    for p in files:
        try:
            text = extract_text(p.name, p.read_bytes())
            (out / "cv_text" / f"{p.stem}.txt").write_text(text, encoding="utf-8")
        except ParseError as exc:
            parse_problems[p.name] = str(exc)

    proc = None
    if args.start_app:
        proc, url, user, password = start_app(out)
    else:
        if not (args.url and args.user and args.password):
            sys.exit("Give --start-app, or --url, --user and --password")
        url, user, password = args.url.rstrip("/"), args.user, args.password

    run = {"started": stamp, "jd_file": str(args.jd), "cv_folder": str(args.cvs), "files": [p.name for p in files],
           "parse_problems": parse_problems, "errors": []}
    try:
        client = httpx.Client(base_url=url, auth=(user, password), timeout=httpx.Timeout(900, connect=30))
        health = client.get("/api/health").json()
        provider = args.provider or health["default"]["provider"] or health["providers"][0]["id"]
        listed = next(p for p in health["providers"] if p["id"] == provider)
        if not listed["models"]:
            sys.exit(f"{listed['label']} is not reachable: {listed['error']}. Is the Colab worker running and its link in Backend/.env?")
        model = args.model or (health["default"]["model"] if not args.provider and health["default"]["model"] else listed["models"][0])
        run.update(provider=provider, provider_label=listed["label"], model=model)
        print(f"{listed['label']}: {model}  |  {len(files)} CVs  |  saving to {out}")

        t0 = time.time()
        r = client.post("/api/analyze-jd", data={"jd_text": jd_text, "provider": provider, "model": model})
        run["jd_seconds"] = round(time.time() - t0, 1)
        if r.status_code != 200:
            run["errors"].append(f"analyze-jd {r.status_code}: {r.text[:500]}")
            sys.exit(f"JD analysis failed ({r.status_code}): {r.text[:500]}")
        analysis = r.json()
        (out / "jd_analysis.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8")
        print(f"JD read in {run['jd_seconds']}s: weights {analysis['weights']}, min years {analysis['min_experience_years']}")
        print(f"  must-haves: {analysis['must_haves']}\n  deal-breakers: {analysis['deal_breakers']}")

        t0, results, pings = time.time(), [], 0
        with client.stream("POST", "/api/screen",
                           data={"jd_text": jd_text, "provider": provider, "model": model, "jd_analysis": json.dumps(analysis)},
                           files=[("resumes", (p.name, p.read_bytes())) for p in files]) as resp:
            if resp.status_code != 200:
                resp.read()
                run["errors"].append(f"screen {resp.status_code}: {resp.text[:500]}")
                sys.exit(f"Screening failed ({resp.status_code}): {resp.text[:500]}")
            last = t0
            for line in resp.iter_lines():
                if not line.strip():
                    continue
                event = json.loads(line)
                if event["type"] == "ping":
                    pings += 1
                elif event["type"] == "error":
                    run["errors"].append(event.get("message"))
                    print("ERROR", event.get("message"))
                elif event["type"] == "result":
                    d, now = event["data"], time.time()
                    d["_seconds"], last = round(now - last, 1), now
                    results.append(d)
                    print(f"  {now - t0:5.0f}s  {d['file_name']:42} " +
                          (f"{d['score']:>3}%  {d['category']}" if d["status"] == "ok" else f"ERROR {d['error']}"), flush=True)
        run.update(screen_seconds=round(time.time() - t0, 1), pings=pings,
                   ok=sum(r["status"] == "ok" for r in results), failed=sum(r["status"] != "ok" for r in results))
        for r in results:
            if r["status"] != "ok":
                run["errors"].append(f"{r['file_name']}: {r.get('error')}")
    finally:
        if proc:
            proc.terminate()
            proc.wait(10)
        (out / ".test.htpasswd").unlink(missing_ok=True)
        (out / "run.json").write_text(json.dumps(run, indent=1, ensure_ascii=False), encoding="utf-8")

    order = sorted(results, key=lambda r: (r["status"] != "ok", -(r.get("score") or 0)))
    (out / "results.json").write_text(json.dumps(order, indent=1, ensure_ascii=False), encoding="utf-8")
    rows = [flat(r, i) for i, r in enumerate(order, 1)]
    with open(out / "results.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    previous = {}
    if args.compare and (args.compare / "results.json").exists():
        previous = {r["file_name"]: r for r in json.loads((args.compare / "results.json").read_text(encoding="utf-8"))}

    md = [f"# Screening run {stamp}", "",
          f"- JD: `{args.jd.name}` ({analysis['job_title']}), CVs: {len(files)} from `{args.cvs}`",
          f"- Model: {run['model']} on {run['provider_label']}",
          f"- Time: JD {run['jd_seconds']}s, screening {run['screen_seconds']}s ({run['screen_seconds'] / max(len(files), 1):.0f}s per CV), {pings} keep-alive pings",
          f"- Result: {run['ok']} ok, {run['failed']} failed" + (f"; parse problems: {parse_problems}" if parse_problems else ""),
          "", "## How the AI read the JD", "",
          f"- Weights: {analysis['weights']} ({analysis['weight_reason']})",
          f"- Minimum experience: {analysis['experience_requirement']}",
          "- Must-haves: " + "; ".join(analysis["must_haves"]),
          "- Deal-breakers: " + ("; ".join(analysis["deal_breakers"]) or "none"),
          "", "## Shortlist", "",
          "| # | Candidate | File | Score | Category | S/E/Ed/F | Rel. yrs | Missing deal-breakers | Missing must-haves |" + (" Prev |" if previous else ""),
          "|---|---|---|---|---|---|---|---|---|" + ("---|" if previous else "")]
    for row in rows:
        prev = previous.get(row["file"])
        prev_cell = f" {prev.get('score')}% |" if prev else (" - |" if previous else "")
        md.append(f"| {row['rank']} | {row['candidate']} | {row['file']} | {row['score_pct']}% | {row['category']} | "
                  f"{row['skills']}/{row['experience']}/{row['education']}/{row['fit']} | {row['relevant_years']} | "
                  f"{row['missing_deal_breakers']} | {row['missing_must_haves']} |{prev_cell}")
    md += ["", "## Per-candidate detail", ""]
    for r in order:
        md.append(f"### {r.get('candidate_name') or r['file_name']} ({r['file_name']})")
        if r["status"] != "ok":
            md += [f"ERROR: {r.get('error')}", ""]
            continue
        md.append(f"{r['score']}% {r['category']}. {r['summary']}")
        for m in r["must_haves"]:
            mark = {True: "met", False: "MISSING", None: "check"}[m["met"]]
            md.append(f"- [{mark}]{' (deal-breaker)' if m['deal_breaker'] else ''} {m['requirement']}: {m['evidence']}")
        md.append("- Positions: " + "; ".join(f"{p['title']} ({p['period']}, {p['years']}y{', relevant' if p['relevant'] else ''})" for p in r["positions"]))
        md += [f"- Strengths: {'; '.join(r['strengths'])}", f"- Concerns: {'; '.join(r['concerns'])}", ""]
    if run["errors"]:
        md += ["## Errors", ""] + [f"- {e}" for e in run["errors"]]
    (out / "summary.md").write_text("\n".join(md), encoding="utf-8")
    print(f"\nSaved: {out}\n  summary.md, results.csv, results.json, jd_analysis.json, run.json, cv_text/")
    if previous:
        moved = [(r["file_name"], previous[r["file_name"]].get("score"), r.get("score")) for r in order
                 if r["file_name"] in previous and previous[r["file_name"]].get("score") != r.get("score")]
        print(f"Compared with {args.compare.name}: {len(previous) - len(moved)} unchanged, moved: {moved or 'none'}")
    sys.exit(1 if run["failed"] or run["errors"] else 0)


if __name__ == "__main__":
    main()
