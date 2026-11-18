import { useRef, useState } from "react";
import { UploadIcon, fileExt, fileSize } from "./JdInput.jsx";

const ALLOWED = [".pdf", ".docx", ".txt"];

export default function ResumeUpload({ files, onChange, maxFiles, disabled }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [warning, setWarning] = useState("");

  function addFiles(list) {
    const incoming = Array.from(list);
    const valid = incoming.filter((f) => ALLOWED.some((ext) => f.name.toLowerCase().endsWith(ext)));
    const notes = [];
    if (valid.length < incoming.length) notes.push(`${incoming.length - valid.length} file(s) skipped (only PDF, DOCX and TXT are allowed)`);

    const existing = new Set(files.map((f) => `${f.name}:${f.size}`));
    const fresh = valid.filter((f) => !existing.has(`${f.name}:${f.size}`));

    const room = maxFiles - files.length;
    if (fresh.length > room) notes.push(`Only ${maxFiles} resumes allowed; ${fresh.length - room} not added`);

    setWarning(notes.join(". "));
    onChange([...files, ...fresh.slice(0, Math.max(room, 0))]);
  }

  return (
    <section className="card">
      <div className="card-header">
        <div className="card-title">
          <span className="card-icon" aria-hidden="true">
            <PeopleIcon />
          </span>
          <div>
            <h3>Resumes</h3>
            <span className="muted small">The candidates to screen</span>
          </div>
        </div>
        <span className={`count-pill${files.length ? " filled" : ""}`}>
          {files.length} / {maxFiles}
        </span>
      </div>

      <button
        type="button"
        className={`dropzone${dragging ? " dragging" : ""}${files.length ? " compact" : ""}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) addFiles(e.dataTransfer.files);
        }}
        disabled={disabled || files.length >= maxFiles}
      >
        <UploadIcon />
        <strong>{files.length ? "Add more resumes" : "Drop resumes here, or click to browse"}</strong>
        <span>PDF, DOCX or TXT, up to {maxFiles} files</span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED.join(",")}
        multiple
        hidden
        onChange={(e) => {
          addFiles(e.target.files || []);
          e.target.value = "";
        }}
      />

      {warning && <p className="warning">{warning}</p>}

      {files.length > 0 && (
        <>
          <ul className="file-list">
            {files.map((file, index) => (
              <li key={`${file.name}:${file.size}`} className="file-row">
                <span className="file-icon">{fileExt(file.name)}</span>
                <span className="file-name">{file.name}</span>
                <span className="muted small">{fileSize(file.size)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onChange(files.filter((_, i) => i !== index))}
                  disabled={disabled}
                  aria-label={`Remove ${file.name}`}
                >
                  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
                    <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="link-btn" onClick={() => onChange([])} disabled={disabled}>
            Clear all
          </button>
        </>
      )}
    </section>
  );
}

function PeopleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <circle cx="9" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.6c1.6.6 2.7 2.1 3 4.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
