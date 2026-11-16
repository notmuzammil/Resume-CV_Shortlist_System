const STORAGE_KEY = "resume-shortlister.model";

// how each kind of provider is described on its button (kind comes from /api/health)
const KIND = {
  api: { title: "Cloud API", hint: "Hosted model, needs an API key" },
  local: { title: "Local CUDA", hint: "Ollama on this PC's GPU" },
  colab: { title: "Colab GPU", hint: "Ollama on the Colab worker" },
};

export function initialModel(health) {
  const offered = (health.providers || []).flatMap((p) => p.models.map((model) => ({ provider: p.id, model })));
  const isOffered = (choice) => offered.some((o) => o.provider === choice?.provider && o.model === choice?.model);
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

export default function ModelSelect({ providers, value, onChange, disabled }) {
  const current = providers.find((p) => p.id === value?.provider);

  function choose(choice) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    } catch {
    }
    onChange(choice);
  }

  function pickMethod(provider) {
    if (provider.models.length) choose({ provider: provider.id, model: provider.models[0] });
  }

  return (
    <div className="model-select">
      <span className="muted small">AI method</span>
      <div className="method-options" role="radiogroup" aria-label="AI method">
        {providers.map((p) => {
          const kind = KIND[p.kind] || KIND.api;
          const down = !p.models.length;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={p.id === value?.provider}
              className={`method ${p.id === value?.provider ? "active" : ""}`}
              onClick={() => pickMethod(p)}
              disabled={disabled || down}
              title={down ? `${p.label}: ${p.error || "no models"}. Is it running?` : kind.hint}
            >
              <strong>{kind.title}</strong>
              <span className="small">{down ? p.error || "No models" : p.label}</span>
            </button>
          );
        })}
      </div>
      {!value && <p className="muted small">No AI method is reachable. Check Backend/.env and that the model server is running.</p>}
      {current && current.models.length > 1 && (
        <select
          className="jd-text"
          aria-label="Model"
          value={value.model}
          onChange={(e) => choose({ provider: current.id, model: e.target.value })}
          disabled={disabled}
        >
          {current.models.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>
      )}
      {current && current.models.length === 1 && <span className="muted small">Model: {value.model}</span>}
    </div>
  );
}
