"""Unit tests for app/parsers.py text cleaning.  Run from Backend/:  python tests/test_parsers.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.parsers import _clean  # noqa: E402


def test_letter_spaced_headings_are_joined():
    assert _clean("P R O F E S S I O N A L  S U M M A R Y\nText") == "PROFESSIONAL SUMMARY\nText"
    assert _clean("E D U C A T I O N") == "EDUCATION"


def test_normal_text_is_untouched():
    text = "Skills: C, C++, R and Go. Grade A in Maths. M A Khan, B.E. 2019"
    assert _clean(text) == text


def test_ligatures_are_normalised():
    assert _clean("signiﬁcantly improved workﬂow") == "significantly improved workflow"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
