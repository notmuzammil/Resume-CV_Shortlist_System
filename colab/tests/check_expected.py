"""Grades a saved screening (Backend/logs/screenings/*.json) against expected outcomes.

Usage: python colab/tests/check_expected.py SCREENING.json EXPECTED.json

EXPECTED.json maps a file-name prefix (e.g. "9 - ") to what must hold, all keys optional:
  {"9 - ": {"categories": ["Suitable", "Highly Suitable"], "overqualified": false, "max_rank": 3,
            "degree": "met" | "missing" | "check", "met": ["MERN"], "min_relevant_years": 0.2}}
"degree" checks the deal-breaker outcome; "met" lists words of must-haves that must not be missing.
"""
import json
import sys
from pathlib import Path


def main() -> None:
    record = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    expected = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    results = [r for r in record["results"] if r["status"] == "ok"]
    # same order as the UI: category, then candidates at the role's level before overqualified ones, then score
    ranked = sorted(results, key=lambda r: ({"Highly Suitable": 0, "Suitable": 1, "Moderate": 2}.get(r["category"], 3),
                                            bool(r.get("overqualified")), -r["score"]))
    failures, checks = [], 0

    def check(ok: bool, what: str) -> None:
        nonlocal checks
        checks += 1
        if not ok:
            failures.append(what)

    for prefix, want in expected.items():
        r = next((x for x in results if x["file_name"].startswith(prefix)), None)
        if r is None:
            check(False, f"{prefix}: no result")
            continue
        name = f"{r['file_name']} ({r['score']}% {r['category']})"
        rank = ranked.index(r) + 1
        if "categories" in want:
            check(r["category"] in want["categories"], f"{name}: category should be {' or '.join(want['categories'])}")
        if "overqualified" in want:
            check(bool(r.get("overqualified")) == want["overqualified"],
                  f"{name}: overqualified should be {want['overqualified']} (got {r.get('overqualified')})")
        if "max_rank" in want:
            check(rank <= want["max_rank"], f"{name}: rank {rank}, should be in the top {want['max_rank']}")
        if "degree" in want:
            deal = [m for m in r["must_haves"] if m["deal_breaker"]]
            got = {True: "met", False: "missing", None: "check"}[deal[0]["met"]] if deal else "none"
            check(got == want["degree"], f"{name}: degree should be {want['degree']} (got {got}: {deal[0]['evidence'][:80] if deal else ''})")
        for word in want.get("met", []):
            bad = [m for m in r["must_haves"] if word.lower() in m["requirement"].lower() and m["met"] is False]
            check(not bad, f"{name}: '{word}' must-have should not be missing ({bad[0]['evidence'][:80] if bad else ''})")
        if "min_relevant_years" in want:
            check((r.get("relevant_experience_years") or 0) >= want["min_relevant_years"],
                  f"{name}: relevant years {r.get('relevant_experience_years')} < {want['min_relevant_years']}")

    print(f"{record.get('job_title')} | {record.get('model')} | {record.get('seconds')}s")
    for i, r in enumerate(ranked, 1):
        flags = (" OVERQUALIFIED" if r.get("overqualified") else "") + (f" missing-DB {r['failed_deal_breakers']}" if r["failed_deal_breakers"] else "")
        print(f"  {i:>2}. {r['score']:>3}% {r['category']:16} {r['file_name']:42} rel {r['relevant_experience_years']}{flags}")
    print(f"\n{checks - len(failures)} of {checks} checks passed")
    for f in failures:
        print("  FAIL", f)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
