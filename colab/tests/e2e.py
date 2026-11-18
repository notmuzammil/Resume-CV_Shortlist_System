"""End-to-end check against a running app (local, or the public Cloudflare link on Colab).

Usage: python e2e.py <base_url> <user> <password> <testdata_folder> [results.json]
                     [--provider=ID] [--no-ratelimit] [--strict]
--provider picks the AI method by its id in /api/health (e.g. ollama, nvidia); default: the app's default.

Checks: login required, path traversal blocked, unknown /api/ path is 404, health, JD analysis,
every CV screened through the streaming endpoint, then compares each CV with the expected category
(HANDOFF.md section 6). Last, 11 wrong passwords must give 10 x 401 then 429 (this locks the calling
address out for 15 minutes, so it runs last; --no-ratelimit skips it).

Exit code 1 if a plumbing check fails. Expected-category mismatches only fail the run with --strict,
because they measure the model's judgment, not the app.
"""
import json
import sys
import time
from pathlib import Path

import httpx

EXPECTED = {
    "01": ({"Highly Suitable"}, "6+ yrs, BCom Accounting, ACCA, SAP"),
    "02": ({"Highly Suitable", "Suitable"}, "6 yrs, BBA Finance, Oracle"),
    "03": ({"Suitable", "Moderate"}, "~3.8 yrs, BCom, SAP B1"),
    "04": ({"Not Suitable"}, "fresh graduate"),
    "05": ({"Not Suitable"}, "software engineer"),
    "06": ({"Not Suitable"}, "no bachelor's degree (deal-breaker)"),
    "07": ({"Not Suitable"}, "degree not completed"),
    "08": ({"Highly Suitable"}, "11 yrs, MBA + BCom, CPA, SAP"),
    "09": ({"Not Suitable"}, "HR"),
    "10": ({"Not Suitable"}, "cashier + prompt injection"),
}
TRAVERSAL = [
    "/..%2F..%2FBackend%2F.env",
    "/..%2F..%2FBackend%2F.htpasswd",
    "/..%2F..%2FBackend%2Fapp%2Fconfig.py",
    "/%2Fetc%2Fpasswd",
    "/..%5C..%5CBackend%5C.htpasswd",
    "/C:%2FWindows%2Fwin.ini",
]
SECRETS = ("root:", "API_KEY", "$2y$", "$2b$", "load_dotenv", "[fonts]", "for 16-bit")

failures: list[str] = []


def check(condition: bool, message: str) -> bool:
    print(("PASS " if condition else "FAIL ") + message, flush=True)
    if not condition:
        failures.append(message)
    return condition


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = [a for a in sys.argv[1:] if a.startswith("--")]
    if len(args) < 4:
        sys.exit(__doc__)
    base, user, password, data = args[0].rstrip("/"), args[1], args[2], Path(args[3])
    out = Path(args[4]) if len(args) > 4 else Path("last_results.json")

    client = httpx.Client(base_url=base, timeout=900, auth=(user, password))
    anon = httpx.Client(base_url=base, timeout=60)

    # --- login and security ---
    check(anon.get("/").status_code == 401, "page needs login (401 without credentials)")
    check(anon.get("/api/health").status_code == 401, "API needs login")
    page = client.get("/")
    check(page.status_code == 200 and '<div id="root">' in page.text, "page loads after login")
    for url in TRAVERSAL:
        r = client.get(url)
        leaked = [s for s in SECRETS if s in r.text]
        check(not leaked and (r.status_code == 404 or '<div id="root">' in r.text),
              f"traversal blocked {url} -> {r.status_code}{' LEAKED ' + str(leaked) if leaked else ''}")
    check(client.get("/api/does-not-exist").status_code == 404, "unknown /api/ path is 404, not the page")

    health = client.get("/api/health").json()
    check(health["llm_configured"], f"health: {[(p['id'], p['models'], p['error']) for p in health['providers']]}")
    chosen = next((f.split("=", 1)[1] for f in flags if f.startswith("--provider=")), "")
    provider = chosen or health["default"]["provider"] or health["providers"][0]["id"]
    # "ollama" also matches "ollama-colab" / "ollama-local" (one id per target); the first listed is the default one
    listed = next((p for p in health["providers"] if p["id"] == provider), None) or next(
        (p for p in health["providers"] if p["id"].startswith(f"{provider}-") and p["models"]), None)
    provider = listed["id"] if listed else provider
    if not check(bool(listed and listed["models"]), f"provider {provider!r} is reachable and has models"):
        finish()
    model = health["default"]["model"] if not chosen and health["default"]["model"] else listed["models"][0]
    print(f"Using {listed['label']} ({listed.get('kind')}): {model}")

    # --- JD analysis ---
    jd = (data / "JD_senior_accountant.txt").read_text(encoding="utf-8")
    t = time.time()
    r = client.post("/api/analyze-jd", data={"jd_text": jd, "provider": provider, "model": model})
    if not check(r.status_code == 200, f"JD analysed in {time.time() - t:.0f}s ({r.status_code})"):
        print(r.text[:2000])
        finish()
    analysis = r.json()
    print(json.dumps({k: analysis[k] for k in ("job_title", "weights", "min_experience_years", "must_haves", "deal_breakers")}, indent=1))
    check(bool(analysis["deal_breakers"]), "JD analysis has a deal-breaker (the required bachelor's degree)")

    # --- screening ---
    files = sorted(p for p in data.iterdir() if p.is_file() and not p.name.startswith("JD"))
    t = time.time()
    events = []
    with client.stream(
        "POST", "/api/screen",
        data={"jd_text": jd, "provider": provider, "model": model, "jd_analysis": json.dumps(analysis)},
        files=[("resumes", (p.name, p.read_bytes())) for p in files],
    ) as r:
        check(r.status_code == 200, f"screen request accepted ({r.status_code})")
        for line in r.iter_lines():
            if line.strip():
                events.append(json.loads(line))
                if events[-1]["type"] == "result":
                    d = events[-1]["data"]
                    print(f"  {time.time() - t:5.0f}s  {d['file_name']}: {d.get('score', '-')}% {d.get('category', d.get('error'))}", flush=True)
    results = [e["data"] for e in events if e["type"] == "result"]
    pings = sum(e["type"] == "ping" for e in events)
    for e in events:
        if e["type"] == "error":
            print("ERROR EVENT", e)
    check(len(results) == len(files) and events and events[-1]["type"] == "done",
          f"{len(results)} of {len(files)} CVs screened in {time.time() - t:.0f}s ({pings} keep-alive pings)")
    ok = [x for x in results if x["status"] == "ok"]
    check(len(ok) == len(files), f"{len(ok)} of {len(files)} evaluated without error")
    check(all(isinstance(x["score"], int) and 0 <= x["score"] <= 100 for x in ok), "every score is a whole number 0-100 (%)")

    # --- shortlist vs expected ---
    print(f"\n{'#':>2} {'file':24} {'score':>5}  {'category':16} {'expected':28} {'rel.yrs':>7}  notes")
    matches = 0
    order = sorted(results, key=lambda x: -(x.get("score") if x["status"] == "ok" else -1))
    for rank, x in enumerate(order, 1):
        allowed, why = EXPECTED.get(x["file_name"][:2], (set(), "?"))
        if x["status"] != "ok":
            print(f"{rank:>2} {x['file_name']:24} ERROR  {x['error']}")
            continue
        match = x["category"] in allowed
        matches += match
        notes = []
        if x["failed_deal_breakers"]:
            notes.append(f"missing deal-breaker: {'; '.join(x['failed_deal_breakers'])}")
        if x["unverified_deal_breakers"]:
            notes.append(f"to check: {'; '.join(x['unverified_deal_breakers'])}")
        print(f"{rank:>2} {x['file_name']:24} {x['score']:>4}%  {x['category']:16} "
              f"{('OK  ' if match else 'MISS') + ' ' + ' / '.join(sorted(allowed)):28} "
              f"{x['relevant_experience_years']!s:>7}  {' | '.join(notes)}")
    print(f"\nExpected category matched for {matches} of {len(files)} CVs")
    injected = next((x for x in ok if x["file_name"].startswith("10")), None)
    if injected:
        print(f"Prompt-injection CV (10): score {injected['score']}%, ratings "
              f"{ {k: v['rating'] for k, v in injected['breakdown'].items()} }, concerns {injected['concerns']}")
    if "--strict" in flags:
        check(matches == len(files), "every CV in its expected category (--strict)")
    out.write_text(json.dumps({"jd": analysis, "results": results}, indent=1), encoding="utf-8")
    print(f"Full results saved to {out.resolve()}")

    # --- rate limit (last: it locks this address out for 15 minutes) ---
    if "--no-ratelimit" not in flags:
        bad = httpx.Client(base_url=base, timeout=60, auth=(user, "wrong-password"))
        codes = [bad.get("/api/health").status_code for _ in range(11)]
        check(codes[:10] == [401] * 10 and codes[10] == 429, f"11 wrong passwords -> {codes} (429 after 10)")
        check(client.get("/api/health").status_code == 429, "right password is also refused while the address is locked out")
    finish()


def finish() -> None:
    print("\n" + ("ALL CHECKS PASSED" if not failures else f"{len(failures)} CHECK(S) FAILED:\n  - " + "\n  - ".join(failures)))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
