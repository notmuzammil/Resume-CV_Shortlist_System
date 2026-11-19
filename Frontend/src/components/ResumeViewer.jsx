import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { categoryClass } from "../categories.js";

const SAFE_LINK = /^(https?:|mailto:)/i;

/**
 * Side panel that shows one candidate's resume next to the AI's verdict.
 *  - Original: the uploaded file itself (PDF in the browser's viewer, Word through docx-preview).
 *  - AI text: the text the AI actually read, with the quotes it used as evidence highlighted.
 *    Hidden text in a CV (white font, tiny print) shows up here even when the original looks clean.
 * The file never leaves the browser again: it is the same File the user picked for upload.
 */
export default function ResumeViewer({ entries, index, onIndex, onClose, quote }) {
  const { result: r, file } = entries[index];
  const ok = r.status === "ok";
  const kind = fileKind(r.file_name);
  const canOriginal = !!file && kind !== "txt";
  const hasText = !!r.resume_text;

  // the view the user picked; a candidate whose file cannot show it falls back to the other one
  const [view, setView] = useState(quote ? "text" : "original");
  const shown = !canOriginal ? "text" : !hasText ? "original" : view;

  const url = useObjectUrl(file);
  const panelRef = useRef(null);
  const closeRef = useRef(null);

  // focus the panel on open, give focus back on close, stop the page behind from scrolling
  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (quote) setView("text");
  }, [quote]);

  function onKeyDown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (!typing && e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    if (!typing && e.key === "ArrowRight" && index < entries.length - 1) onIndex(index + 1);
    if (e.key === "Tab") trapFocus(e, panelRef.current);
  }

  const name = (ok && r.candidate_name) || r.file_name;

  return (
    <div className="viewer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        ref={panelRef}
        className="viewer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="viewer-title"
        onKeyDown={onKeyDown}
      >
        <header className="viewer-head">
          <div className="viewer-title-row">
            <div className="viewer-who">
              <h2 id="viewer-title">{name}</h2>
              <div className="viewer-meta">
                <span className={`badge ${ok ? categoryClass(r.category) : "cat-error"}`}>
                  {ok ? `${r.score}% · ${r.category}` : "Not processed"}
                </span>
                <span className="viewer-file" title={r.file_name}>
                  {r.file_name}
                </span>
              </div>
            </div>
            <div className="viewer-nav">
              <button
                type="button"
                className="icon-btn"
                onClick={() => onIndex(index - 1)}
                disabled={index === 0}
                aria-label="Previous candidate"
                title="Previous (←)"
              >
                <Arrow dir="left" />
              </button>
              <span className="viewer-count">
                {index + 1} / {entries.length}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onIndex(index + 1)}
                disabled={index === entries.length - 1}
                aria-label="Next candidate"
                title="Next (→)"
              >
                <Arrow dir="right" />
              </button>
              <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="Close resume" title="Close (Esc)">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
                  <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>

          <div className="viewer-tools">
            {canOriginal && hasText ? (
              <div className="segmented" role="group" aria-label="Resume view">
                <button type="button" aria-pressed={shown === "original"} className={shown === "original" ? "active" : ""} onClick={() => setView("original")}>
                  Original
                </button>
                <button type="button" aria-pressed={shown === "text"} className={shown === "text" ? "active" : ""} onClick={() => setView("text")}>
                  Text the AI read
                </button>
              </div>
            ) : (
              <span className="muted small">{shown === "original" ? "Original file" : "Text the AI read"}</span>
            )}
            {url && (
              <div className="viewer-links">
                {kind === "pdf" && (
                  <a className="link-btn" href={url} target="_blank" rel="noopener noreferrer">
                    Open in new tab
                  </a>
                )}
                <a className="link-btn" href={url} download={r.file_name}>
                  Download
                </a>
              </div>
            )}
          </div>
        </header>

        <div className="viewer-body">
          {shown === "original" ? (
            kind === "pdf" ? (
              <iframe key={url} className="viewer-pdf" src={`${url}#view=FitH&navpanes=0`} title={`Resume of ${name}`} />
            ) : (
              <DocxView file={file} onFail={() => hasText && setView("text")} />
            )
          ) : hasText ? (
            <TextView r={r} quote={quote} />
          ) : (
            <p className="viewer-empty">
              {file ? "No text could be read from this file." : "The original file is no longer in the upload list."}
            </p>
          )}
          {!file && hasText && shown === "text" && (
            <p className="viewer-note">The original file was removed from the upload list, so only the text is shown.</p>
          )}
        </div>
      </aside>
    </div>
  );
}

function TextView({ r, quote }) {
  const text = r.resume_text;
  const evidence = useMemo(() => evidenceRanges(r), [r]);
  const scrollRef = useRef(null);
  const markRefs = useRef({});
  const [active, setActive] = useState(null);

  const segments = useMemo(() => splitText(text, evidence.ranges, r.resume_chars_read), [text, evidence, r.resume_chars_read]);

  function jump(key) {
    setActive(key);
    markRefs.current[key]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  // opened from a must-have's "Show in CV": go straight to that quote
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
    const item = quote && evidence.items.find((e) => e.requirement === quote);
    if (item) {
      setActive(item.key);
      markRefs.current[item.key]?.scrollIntoView({ block: "center" });
    } else setActive(null);
  }, [r, quote, evidence]);

  return (
    <div className="viewer-text-wrap">
      {evidence.items.length > 0 && (
        <div className="evidence-bar">
          <span className="muted small">Evidence</span>
          {evidence.items.map((e) => (
            <button
              key={e.key}
              type="button"
              className={`evidence-chip ev-${e.tone}${active === e.key ? " active" : ""}`}
              onClick={() => jump(e.key)}
              title={e.evidence}
            >
              {e.tone === "met" ? "✓" : "?"} {e.requirement}
            </button>
          ))}
        </div>
      )}
      <div ref={scrollRef} className="cv-text">
        {segments.map((s, i) =>
          s.cut ? (
            <span key={i} className="cv-cut" role="note">
              The AI stopped reading here. The rest was not scored.
            </span>
          ) : s.mark ? (
            <mark
              key={i}
              ref={(el) => s.first && (markRefs.current[s.mark.key] = el)}
              className={`ev-${s.mark.tone}${active === s.mark.key ? " active" : ""}`}
              title={s.mark.requirement}
            >
              {s.text}
            </mark>
          ) : (
            <Fragment key={i}>{s.text}</Fragment>
          )
        )}
      </div>
    </div>
  );
}

function DocxView({ file, onFail }) {
  const ref = useRef(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    let cancelled = false;
    const box = ref.current;
    setState("loading");
    box.replaceChildren();
    import("docx-preview")
      .then(({ renderAsync }) =>
        renderAsync(file, box, box, {
          className: "docx",
          inWrapper: true,
          ignoreWidth: true,
          ignoreHeight: true,
          breakPages: true,
          // embedded HTML ("altChunk") would be rendered in a same-origin iframe: never show it
          renderAltChunks: false,
          experimental: false,
        })
      )
      .then(() => {
        if (cancelled) return;
        // a CV can hold any link; only web and mail links stay, and they open outside the app
        box.querySelectorAll("a").forEach((a) => {
          const href = a.getAttribute("href") || "";
          if (href.startsWith("#")) return;
          if (!SAFE_LINK.test(href)) a.removeAttribute("href");
          else Object.assign(a, { target: "_blank", rel: "noopener noreferrer" });
        });
        setState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setState("failed");
        onFail();
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  return (
    <div className="viewer-docx">
      {state === "loading" && (
        <p className="viewer-empty">
          <span className="spinner" aria-hidden="true" /> Opening the Word file…
        </p>
      )}
      {state === "failed" && <p className="viewer-empty">This Word file could not be shown. Download it to open it in Word.</p>}
      <div ref={ref} className="docx-box" />
    </div>
  );
}

/** The quotes the AI gave as evidence, located in the resume text. */
export function evidenceRanges(r) {
  const text = r.resume_text || "";
  if (!text) return { items: [], ranges: [] };
  const index = compactIndex(text);
  const items = [];
  const ranges = [];
  (r.must_haves || []).forEach((m, i) => {
    if (m.met === false || !m.evidence) return;
    const found = findQuote(index, m.evidence);
    if (!found.length) return;
    const item = { key: `m${i}`, requirement: m.requirement, evidence: m.evidence, tone: m.met ? "met" : "check" };
    items.push(item);
    found.forEach(([start, end]) => ranges.push({ start, end, mark: item }));
  });
  return { items, ranges };
}

// letters and digits only, with each one's position in the original text, so a quote
// matches even when the PDF broke its line or spacing differently
function compactIndex(text) {
  let compact = "";
  const pos = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i].toLowerCase();
    if (/[a-z0-9]/.test(c)) {
      compact += c;
      pos.push(i);
    }
  }
  return { compact, pos };
}

const squash = (s) => s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");

function findQuote({ compact, pos }, evidence) {
  const found = [];
  const locate = (part) => {
    const q = squash(part);
    if (q.length < 6) return false;
    const at = compact.indexOf(q);
    if (at < 0) return false;
    found.push([pos[at], pos[at + q.length - 1] + 1]);
    return true;
  };
  // the same separators the backend uses to check quotes; a part that is not found is
  // tried sentence by sentence (the backend may put a note such as "Check manually." first)
  evidence.split(/["“”;|…]|\.\.\./).forEach((part) => {
    if (!locate(part)) part.split(/(?<=[.:])\s+/).forEach(locate);
  });
  return found;
}

function splitText(text, ranges, readUpTo) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out = [];
  const seen = new Set();
  let at = 0;
  const cut = readUpTo && readUpTo < text.length ? readUpTo : null;
  const plain = (from, to) => {
    if (cut != null && from < cut && to > cut) {
      out.push({ text: text.slice(from, cut) }, { cut: true }, { text: text.slice(cut, to) });
    } else if (to > from) out.push({ text: text.slice(from, to) });
    if (cut != null && to === cut) out.push({ cut: true });
  };
  sorted.forEach(({ start, end, mark }) => {
    if (start < at) return; // overlaps a quote already marked
    plain(at, start);
    out.push({ text: text.slice(start, end), mark, first: !seen.has(mark.key) });
    seen.add(mark.key);
    at = end;
  });
  plain(at, text.length);
  return out;
}

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain;charset=utf-8",
};

function useObjectUrl(file) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    // typed from the extension: a File's own type can be empty, and the browser then shows a PDF as raw text
    const next = URL.createObjectURL(new Blob([file], { type: MIME[fileKind(file.name)] }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export function fileKind(name) {
  const ext = (name || "").toLowerCase().split(".").pop();
  return ext === "pdf" ? "pdf" : ext === "docx" ? "docx" : "txt";
}

function trapFocus(e, root) {
  const items = [...root.querySelectorAll("button:not(:disabled), a[href], iframe, [tabindex]:not([tabindex='-1'])")];
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function Arrow({ dir }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
      <path
        d={dir === "left" ? "M9 3 L5 7 L9 11" : "M5 3 L9 7 L5 11"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DocIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
