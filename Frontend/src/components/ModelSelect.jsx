import { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "resume-shortlister.model";

// how each kind of provider is described (kind comes from /api/health)
export const KIND = {
  api: { title: "Cloud API", hint: "Hosted model, needs an API key" },
  local: { title: "Local CUDA", hint: "Ollama on this PC's GPU" },
  colab: { title: "Colab GPU", hint: "Ollama on the Colab worker" },
};

function offeredModels(health) {
  return (health.providers || []).flatMap((p) => p.models.map((model) => ({ provider: p.id, model })));
}

export function initialModel(health, current = null) {
  const offered = offeredModels(health);
  const isOffered = (choice) => offered.some((o) => o.provider === choice?.provider && o.model === choice?.model);
  if (isOffered(current)) return current;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
  }
  if (isOffered(saved)) return saved;
  const fallback = health.default || {};
  if (isOffered(fallback)) return fallback;
  return offered.find((o) => o.provider === fallback.provider) || offered[0] || null;
}

// online methods first, then offline ones, then the ones not set up in .env
const TONE_ORDER = { on: 0, off: 1, setup: 2 };

function status(p) {
  if (p.configured === false) return { tone: "setup", text: "Not set up" };
  if (!p.models.length) return { tone: "off", text: "Offline" };
  return { tone: "on", text: "Online" };
}

export default function ModelSelect({ providers, value, onChange, disabled, onRefresh, refreshing }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const current = providers.find((p) => p.id === value?.provider);
  const kind = current ? KIND[current.kind] || KIND.api : null;

  useEffect(() => {
    if (!open) return undefined;
    function onPointer(e) {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    }
    function onKey(e) {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(choice) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    } catch {
    }
    onChange(choice);
    setOpen(false);
    buttonRef.current?.focus();
  }

  const onlineCount = providers.filter((p) => p.models.length).length;

  return (
    <div className="method-select" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="method-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        title={disabled ? "The AI method cannot be changed while it is working" : "Choose the AI method and model"}
      >
        <span className={`status-dot ${value ? "on" : "off"}`} aria-hidden="true" />
        <span className="method-trigger-text">
          <span className="method-trigger-label">{kind ? kind.title : "AI method"}</span>
          <span className="method-trigger-model">{value ? value.model : "None online"}</span>
        </span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className={open ? "chevron-up" : ""}>
          <path d="M2 4 L6 8 L10 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div className="method-menu" role="dialog" aria-label="AI method">
          <div className="method-menu-head">
            <div>
              <strong>AI method</strong>
              <span className="muted small">
                {onlineCount} of {providers.length} online
              </span>
            </div>
            <button type="button" className="btn ghost small-btn" onClick={onRefresh} disabled={refreshing}>
              {refreshing ? "Checking…" : "Check again"}
            </button>
          </div>

          {[...providers].sort((a, b) => TONE_ORDER[status(a).tone] - TONE_ORDER[status(b).tone]).map((p) => {
            const k = KIND[p.kind] || KIND.api;
            const s = status(p);
            return (
              <div key={p.id} className={`method-group ${s.tone}`}>
                <div className="method-group-head">
                  <span className={`status-dot ${s.tone}`} aria-hidden="true" />
                  <div className="method-group-name">
                    <strong>{k.title}</strong>
                    <span className="muted small">{p.label}</span>
                  </div>
                  <span className={`status-tag ${s.tone}`}>{s.text}</span>
                </div>
                {p.models.length > 0 ? (
                  <div className="method-models" role="radiogroup" aria-label={`${k.title} models`}>
                    {p.models.map((model) => {
                      const selected = value?.provider === p.id && value?.model === model;
                      return (
                        <button
                          key={model}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`method-model${selected ? " selected" : ""}`}
                          onClick={() => choose({ provider: p.id, model })}
                        >
                          <span className="radio-mark" aria-hidden="true" />
                          {model}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="method-reason small">
                    {p.configured === false
                      ? p.error
                      : p.kind === "colab"
                        ? "The Colab worker is not answering. Start it in Colab, put its link in OLLAMA_COLAB_URL in Backend/.env, restart the app."
                        : p.kind === "local"
                          ? "Ollama is not running on this PC (OLLAMA_LOCAL_HOST)."
                          : `${p.error || "Not reachable"}. Check the provider's URL and key in Backend/.env.`}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
