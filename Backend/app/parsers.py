import io
import os
import re
import unicodedata
from docx import Document
from pypdf import PdfReader

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".txt"}
MIN_TEXT_LENGTH = 50

class ParseError(Exception):
    pass
def extract_text(filename: str, data: bytes) -> str:
    ext = os.path.splitext(filename.lower())[1]
    if ext not in SUPPORTED_EXTENSIONS:
        raise ParseError(f"Unsupported file type '{ext or 'unknown'}'. Please upload PDF, DOCX or TXT.")

    try:
        if ext == ".pdf":
            text = _pdf_text(data)
        elif ext == ".docx":
            text = _docx_text(data)
        else:
            text = data.decode("utf-8", errors="ignore")
    except ParseError:
        raise
    except Exception as exc:
        raise ParseError(f"Could not open file: {exc}") from exc

    text = _clean(text)
    if len(text) < MIN_TEXT_LENGTH:
        raise ParseError("No readable text found. The file may be a scanned image or empty.")
    return text


def _pdf_text(data: bytes) -> str:
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception as exc:
            raise ParseError("PDF is password protected.") from exc
    return "\n".join(_page_text(page) for page in reader.pages)


def _page_text(page) -> str:
    text = page.extract_text() or ""
    # Some PDFs (e.g. exported from Google Docs) come out as one word per line, which breaks up every
    # phrase and date. pypdf's layout mode rebuilds the lines for those pages.
    lines = [line for line in text.splitlines() if line.strip()]
    if len(lines) >= 30 and sum(len(line.split()) == 1 for line in lines) / len(lines) > 0.6:
        try:
            layout = page.extract_text(extraction_mode="layout") or ""
        except Exception:
            return text
        if layout.strip():
            return layout
    return text


def _docx_text(data: bytes) -> str:
    doc = Document(io.BytesIO(data))
    parts = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            cells = []
            for cell in row.cells:
                if cell.text not in cells:
                    cells.append(cell.text)
            parts.append(" | ".join(cells))
    return "\n".join(parts)


# A letter-spaced heading ("P R O F E S S I O N A L  S U M M A R Y"): 3+ single letters each followed by one space.
_SPACED_WORD = re.compile(r"(?<![^\s|•·:(])(?:[A-Za-z&] ){2,}[A-Za-z&](?![^\s|•·:),])")


def _clean(text: str) -> str:
    text = unicodedata.normalize("NFKC", text.replace("\x00", ""))  # NFKC also turns ligatures like "ﬁ" into "fi"
    text = _SPACED_WORD.sub(lambda m: m.group(0).replace(" ", ""), text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n\n", text)
    return text.strip()
