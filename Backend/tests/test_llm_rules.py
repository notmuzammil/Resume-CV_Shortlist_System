"""Unit tests for the rule-based checks in app/llm.py (no AI model needed).

Run from Backend/:  python -m pytest tests -q     (or: python tests/test_llm_rules.py)
"""
import datetime
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import llm  # noqa: E402

TODAY = datetime.date(2026, 11, 17)
SHAMIQ = "Education\nILMA University (formerly IBT), Bachelor of Science, Computer Science 2023\nSkills: React.js, Node.js"
SUMIT = "FAST – National University of Computer and Emerging Sciences Aug 2022 – June 2026\nBachelor of Science in Computer Science"
CS_REQ = "Bachelor's or Master's in Computer Science or related field"


def check(requirement, item, resume, deal_breaker=True):
    return llm._match_must_haves([requirement], [requirement] if deal_breaker else [], [item], resume, TODAY)[0]


def test_year_month():
    assert llm._year_month("June 2026") == (2026, 6)
    assert llm._year_month("2026-06") == (2026, 6)
    assert llm._year_month("06/2026") == (2026, 6)
    assert llm._year_month("Aug 2022 – June 2026") == (2026, 6)
    assert llm._year_month("2023") == (2023, None)
    assert llm._year_month("no date") == (None, None)


def test_degree_finished_with_month_name():
    assert llm._degree_finished("June 2026", SUMIT, TODAY) is True
    assert llm._degree_finished("Expected 2027", "expected 2027", TODAY) is False
    assert llm._degree_finished("Dec 2026", "Dec 2026", TODAY) is False


def test_ai_marked_completed_matching_degree_missing_is_corrected():
    item = {"requirement": CS_REQ, "met": False, "degree_end": "2023",
            "evidence": "ILMA University (formerly IBT), Bachelor of Science, Computer Science 2023"}
    assert check(CS_REQ, item, SHAMIQ)["met"] is True


def test_in_progress_degree_stays_missing():
    resume = "Bachelor of Computer Science (BSCS) — DHA Suffa University, Karachi (Final Year — Expected 2027)"
    item = {"requirement": CS_REQ, "met": False, "degree_end": "Expected 2027",
            "evidence": "Bachelor of Computer Science (BSCS) — DHA Suffa University, Karachi (Final Year — Expected 2027)"}
    assert check(CS_REQ, item, resume)["met"] is False


def test_wrong_field_stays_missing():
    req = "Bachelor's degree in Accounting, Finance or Commerce"
    resume = "BS Computer Science, FAST NUCES, 2013 - 2017"
    item = {"requirement": req, "met": False, "degree_end": "2017", "evidence": "BS Computer Science, FAST NUCES, 2013 - 2017"}
    assert check(req, item, resume)["met"] is False


def test_diploma_does_not_count_as_bachelor():
    req = "Bachelor's degree in Accounting, Finance or Commerce"
    resume = "Diploma of Associate Engineering (DAE) in Electrical, Government College of Technology, 2013 - 2015"
    item = {"requirement": req, "met": False, "degree_end": "2015", "evidence": resume}
    assert check(req, item, resume)["met"] is False


def test_evidence_not_in_resume_is_not_trusted():
    item = {"requirement": CS_REQ, "met": False, "degree_end": "2023", "evidence": "Bachelor of Science, Computer Science 2023"}
    assert check(CS_REQ, item, "Matriculation 2015. Cashier.")["met"] is False


def test_sixteen_years_any_field():
    req = "Bachelor's degree (16 years of education)"
    resume = "BBA, IBA Karachi, 2016 - 2020"
    item = {"requirement": req, "met": False, "degree_end": "2020", "evidence": "BBA, IBA Karachi, 2016 - 2020"}
    assert check(req, item, resume)["met"] is True


def test_degree_without_year_says_year_not_stated():
    resume = ("Vice President Nov 2025 – Present\nEDUCATION\n"
              "• Bachelor of Science in Computer Science (BSCS) - Virtual University\n"
              "• ACCP (Aptech Certified Computer Professional) - Aptech NN, 2018")
    req = "Bachelor's degree (16 years of education)"
    item = {"requirement": req, "met": True, "degree_end": "Present",  # the AI borrowed "Present" from the job line
            "evidence": "Bachelor of Science in Computer Science (BSCS) - Virtual University"}
    result = check(req, item, resume)
    assert result["met"] is None
    assert result["evidence"].startswith("Graduation year not stated on the CV.") and "Present" not in result["evidence"]


def test_completed_degree_in_current_year_by_month():
    item = {"requirement": CS_REQ, "met": True, "degree_end": "June 2026",
            "evidence": "Bachelor of Science in Computer Science"}
    assert check(CS_REQ, item, SUMIT)["met"] is True


def test_mern_named_by_its_parts():
    resume = "Skills: React, Next.js, Node.js, Express.js, MongoDB, PostgreSQL"
    item = {"requirement": "Strong foundation in MERN Stack", "met": False, "evidence": "Not mentioned in resume"}
    result = check("Strong foundation in MERN Stack", item, resume, deal_breaker=False)
    assert result["met"] is True and "MongoDB, Express, React, Node.js" in result["evidence"]


def test_mern_with_a_missing_part_stays_missing():
    resume = "Skills: Node.js, MongoDB, Laravel, PHP"  # no React, no Express
    item = {"requirement": "Strong foundation in MERN Stack", "met": False, "evidence": "Not mentioned in resume"}
    assert check("Strong foundation in MERN Stack", item, resume, deal_breaker=False)["met"] is False


ENTRY_JD = {"job_title": "AI Full Stack Engineer", "weights": {"skills": 40, "experience": 30, "education": 20, "fit": 10},
            "min_experience_years": 0.5, "max_experience_years": 0.5, "experience_requirement": "6+ months",
            "must_haves": [], "deal_breakers": []}


def evaluate(jd, start, ratings=9):
    data = {"positions": [{"title": "Engineer", "start": start, "end": "Present", "relevant": True}],
            "ratings": {k: ratings for k in ("skills", "experience", "education", "fit")}, "must_haves": []}
    return llm._normalize_resume(data, jd, TODAY, "resume")


def test_senior_on_entry_level_role_is_flagged_and_capped():
    r = evaluate(ENTRY_JD, "2017-01")  # ~10 years for a 0-6 month role
    assert r["overqualified"] and "6 months" in r["overqualified"]
    assert r["score"] == 90 and r["category"] == "Suitable"


def test_level_fit_candidate_is_not_flagged():
    r = evaluate(ENTRY_JD, "2025-06")  # ~1.5 years
    assert r["overqualified"] is None and r["category"] == "Highly Suitable"


def test_no_upper_limit_means_no_flag():
    r = evaluate({**ENTRY_JD, "max_experience_years": None}, "2010-01")
    assert r["overqualified"] is None and r["category"] == "Highly Suitable"


def test_one_named_alternative_meets_the_must_have():
    req = "Next.js or Angular or Vue.js"
    item = {"requirement": req, "met": False, "evidence": "Not mentioned in resume"}
    assert check(req, item, "Frontend Technologies: React, Angular, HTML, CSS", deal_breaker=False)["met"] is True
    assert check(req, item, "Built with Vue and Laravel", deal_breaker=False)["met"] is True
    # "next" alone is an ordinary word: only Next.js / NextJS count
    assert check(req, item, "Planned the next release with React", deal_breaker=False)["met"] is False


def test_long_alternatives_are_left_to_the_ai():
    req = "Experience integrating OpenAI or similar LLM APIs"
    item = {"requirement": req, "met": False, "evidence": "Not mentioned in resume"}
    assert check(req, item, "Used OpenAI in a project", deal_breaker=False)["met"] is False


def test_developer_job_is_relevant_for_software_role():
    data = {"positions": [{"title": "Senior Backend Developer", "start": "2019-01", "end": "Present", "relevant": False},
                          {"title": "Regional Head - Outgoing Sales", "start": "2017-01", "end": "2018-12", "relevant": False}],
            "ratings": {k: 5 for k in ("skills", "experience", "education", "fit")}, "must_haves": []}
    r = llm._normalize_resume(data, ENTRY_JD, TODAY, "resume")
    assert [p["relevant"] for p in r["positions"]] == [True, False]


def test_missing_half_the_must_haves_caps_at_moderate():
    jd = {**ENTRY_JD, "max_experience_years": None, "min_experience_years": None,
          "must_haves": ["MERN stack", "Vue.js or Angular", "OpenAI API", "MySQL"]}
    data = {"positions": [], "ratings": {k: 8 for k in ("skills", "experience", "education", "fit")},
            "must_haves": [{"requirement": "MERN stack", "met": False, "evidence": "Not mentioned in resume"},
                           {"requirement": "Vue.js or Angular", "met": False, "evidence": "Not mentioned in resume"},
                           {"requirement": "OpenAI API", "met": True, "evidence": "OpenAI API"},
                           {"requirement": "MySQL", "met": True, "evidence": "MySQL"}]}
    r = llm._normalize_resume(data, jd, TODAY, "Skills: OpenAI API, MySQL")
    assert r["score"] == 80 and r["category"] == "Moderate"


def test_education_years_must_have_is_kept():
    import asyncio

    async def fake_complete(prompt, max_tokens, provider, model):
        return {"job_title": "AI Full Stack Engineer", "weights": {"skills": 40, "experience": 30, "education": 20, "fit": 10},
                "min_experience_years": 0.5, "experience_requirement": "6+ months",
                "must_haves": ["Bachelor's degree (16 years of education)", "6+ months of full stack experience",
                               "Strong foundation in MERN Stack"],
                "deal_breakers": ["Bachelor's degree (16 years of education)"]}, model

    original = llm._complete_json
    llm._complete_json = fake_complete
    try:
        jd = asyncio.run(llm.analyze_jd("jd", None, "m"))
    finally:
        llm._complete_json = original
    assert jd["must_haves"][0] == "Bachelor's degree (16 years of education)"
    assert jd["deal_breakers"] == ["Bachelor's degree (16 years of education)"]


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
