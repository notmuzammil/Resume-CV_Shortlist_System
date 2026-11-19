import { useEffect, useRef, useState } from "react";
import { categoryClass } from "../categories.js";

const SAFE_LINK = /^(https?:|mailto:)/i;

/**
 * Side panel that shows a candidate's resume exactly as it was uploaded: a PDF in the browser's
 * own viewer, a Word file rendered as a document, a text file as it is. It is the same File the
 * user picked, so nothing is stored on the server.
 */
export default function ResumeViewer({ entries, index, onIndex, onClose }) {
  const { result: r, file } = entries[index];
  const ok = r.status === "ok";
  const kind = fileKind(r.file_name);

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

          {url && (
            <div className="viewer-tools">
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
        </header>

        <div className="viewer-body">
          {!file ? (
            <p className="viewer-empty">This file was removed from the upload list. Add it again to view it.</p>
          ) : kind === "pdf" ? (
            url && <iframe key={url} className="viewer-pdf" src={`${url}#view=FitH&navpanes=0`} title={`Resume of ${name}`} />
          ) : kind === "docx" ? (
            <DocxView file={file} />
          ) : (
            <TextFileView file={file} />
          )}
        </div>
      </aside>
    </div>
  );
}

function DocxView({ file }) {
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

// a .txt resume, shown as the file holds it
function TextFileView({ file }) {
  const [text, setText] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setText(null);
    file.text().then(
      (t) => !cancelled && setText(t),
      () => !cancelled && setText("")
    );
    return () => {
      cancelled = true;
    };
  }, [file]);
  if (text === null) return <p className="viewer-empty">Opening the file…</p>;
  return <div className="cv-text">{text || "This file is empty."}</div>;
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

export function DocIcon({ size = 15 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
