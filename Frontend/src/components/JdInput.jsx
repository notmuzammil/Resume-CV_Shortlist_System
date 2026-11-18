import { useRef, useState } from "react";

const JD_ACCEPT = ".pdf,.docx,.txt";

export default function JdInput({ mode, onModeChange, file, onFileChange, text, onTextChange, disabled }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  return (
    <section className="card">
      <div className="card-header">
        <div className="card-title">
          <span className="card-icon" aria-hidden="true">
            <DocIcon />
          </span>
          <div>
            <h3>Job description</h3>
            <span className="muted small">The role you are hiring for</span>
          </div>
        </div>
        <div className="segmented" role="tablist" aria-label="How to add the job description">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "file"}
            className={mode === "file" ? "active" : ""}
            onClick={() => onModeChange("file")}
            disabled={disabled}
          >
            Upload file
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "text"}
            className={mode === "text" ? "active" : ""}
            onClick={() => onModeChange("text")}
            disabled={disabled}
          >
            Paste text
          </button>
        </div>
      </div>

      {mode === "file" ? (
        file ? (
          <div className="file-row file-row-lg">
            <span className="file-icon">{fileExt(file.name)}</span>
            <span className="file-name">{file.name}</span>
            <span className="muted small">{fileSize(file.size)}</span>
            <button type="button" className="link-btn" onClick={() => onFileChange(null)} disabled={disabled}>
              Remove
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={`dropzone${dragging ? " dragging" : ""}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const dropped = e.dataTransfer.files?.[0];
              if (!disabled && dropped && JD_ACCEPT.split(",").some((ext) => dropped.name.toLowerCase().endsWith(ext))) {
                onFileChange(dropped);
              }
            }}
            disabled={disabled}
          >
            <UploadIcon />
            <strong>Drop the JD here, or click to choose</strong>
            <span>PDF, DOCX or TXT</span>
          </button>
        )
      ) : (
        <>
          <textarea
            className="text-input jd-textarea"
            placeholder="Paste the job description here: role, responsibilities, required skills, experience…"
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            disabled={disabled}
            rows={9}
            aria-label="Job description text"
          />
          {text.trim().length > 0 && text.trim().length < 50 && (
            <p className="muted small">Paste at least 50 characters.</p>
          )}
        </>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={JD_ACCEPT}
        hidden
        onChange={(e) => {
          onFileChange(e.target.files?.[0] || null);
          e.target.value = "";
        }}
      />
    </section>
  );
}

export function fileExt(name) {
  return (name.split(".").pop() || "").toUpperCase().slice(0, 4);
}

export function fileSize(bytes) {
  if (bytes < 1024) return "<1 KB";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function UploadIcon() {
  return (
    <svg className="drop-icon" aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none">
      <path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 14v3.5A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
