"""Checks that the app reads every word of each CV: compares the app's text extraction with PyMuPDF.

Usage: python colab/tests/audit_extraction.py CV_FOLDER      (needs: pip install pymupdf; audit only)

For each PDF it reports words PyMuPDF finds that the app's text is missing, pages that are mostly images
(scans: their words cannot be read without OCR), and link targets that exist only as hyperlinks.
"""
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "Backend"))
from app.parsers import extract_text  # noqa: E402


def words(text: str) -> Counter:
    text = unicodedata.normalize("NFKC", text).lower()
    return Counter(w for w in re.findall(r"[a-z0-9][a-z0-9+#.]*[a-z0-9+#]|[a-z0-9]", text))


def main() -> None:
    folder = Path(sys.argv[1])
    total_missing = 0
    for p in sorted(folder.glob("*.pdf"), key=lambda p: (len(p.name), p.name)):
        app_text = extract_text(p.name, p.read_bytes())
        doc = pymupdf.open(p)
        ref_text = "\n".join(page.get_text() for page in doc)
        a, r = words(app_text), words(ref_text)
        missing = r - a
        n_missing = sum(missing.values())
        total_missing += n_missing
        images = [len(page.get_images()) for page in doc]
        image_pages = [i + 1 for i, page in enumerate(doc) if page.get_images() and len(page.get_text().strip()) < 100]
        links = sorted({l.get("uri") for page in doc for l in page.get_links() if l.get("uri")})
        hidden_links = [u for u in links if u and u.split("//")[-1].rstrip("/").lower() not in app_text.lower()]
        print(f"\n{p.name}: {len(doc)} page(s), app words {sum(a.values())}, PyMuPDF words {sum(r.values())}, "
              f"missing in app: {n_missing} ({100 * n_missing / max(sum(r.values()), 1):.1f}%)")
        if missing:
            print("   missing:", ", ".join(f"{w}x{c}" if c > 1 else w for w, c in missing.most_common(40)))
        if image_pages:
            print(f"   pages that are mostly image (scanned?): {image_pages}")
        if any(images):
            print(f"   images per page: {images}")
        if hidden_links:
            print(f"   link targets not in the text: {hidden_links}")
    print(f"\nTotal words missing across all CVs: {total_missing}")


if __name__ == "__main__":
    main()
