import { CRITERIA } from "../categories.js";

const MAX_MUST_HAVES = 10;

export default function JdSummary({ analysis, editable = false, onChange }) {
  const meta = [analysis.department, analysis.seniority].filter(Boolean).join(" · ");
  const mustHaves = [analysis.experience_requirement, ...analysis.must_haves].filter(Boolean);
  const dealBreakers = analysis.deal_breakers;

  return (
    <div className="req-grid">
      <section className="card">
        <div className="card-header">
          <div>
            <h3>{analysis.job_title}</h3>
            {meta && <span className="muted small">{meta}</span>}
          </div>
          <span className={`status-tag ${editable ? "setup" : "on"}`}>{editable ? "Check before screening" : "In use"}</span>
        </div>

        <h4>Scoring weights</h4>
        <p className="muted small">How much each part counts towards the score.</p>
        <div className="weights">
          {CRITERIA.map(({ key, label }) => (
            <div key={key} className="breakdown-item">
              <div className="breakdown-label">
                <span>{label}</span>
                <strong>{analysis.weights[key]}%</strong>
              </div>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${analysis.weights[key]}%` }} />
              </div>
            </div>
          ))}
        </div>
        {analysis.weight_reason && <p className="note">{analysis.weight_reason}</p>}

        {analysis.nice_to_haves.length > 0 && (
          <>
            <h4 className="spaced">Nice to have</h4>
            <div className="chips">
              {analysis.nice_to_haves.map((n) => (
                <span key={n} className="chip">
                  {n}
                </span>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>Must-haves</h3>
            <span className="muted small">
              {dealBreakers.length} deal-breaker{dealBreakers.length === 1 ? "" : "s"} · {analysis.must_haves.length} must-have
              {analysis.must_haves.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        {editable ? (
          <MustHaveEditor analysis={analysis} onChange={onChange} />
        ) : mustHaves.length ? (
          <>
            <p className="muted small">
              {dealBreakers.length
                ? "Missing a deal-breaker makes a candidate Not Suitable. Other missing must-haves are shown as warnings."
                : "Missing must-haves are shown as warnings. The category follows the score."}
            </p>
            <ul className="req-list">
              {mustHaves.map((m) => (
                <li key={m}>
                  <span>{m}</span>
                  {dealBreakers.includes(m) && <span className="tag-deal-breaker">Deal-breaker</span>}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted small">The JD has no strictly mandatory requirements. Candidates are ranked by score only.</p>
        )}
      </section>
    </div>
  );
}

function MustHaveEditor({ analysis, onChange }) {
  const items = analysis.must_haves;
  const dealBreakers = analysis.deal_breakers;

  function update(mustHaves, nextDealBreakers = dealBreakers) {
    onChange({ ...analysis, must_haves: mustHaves, deal_breakers: nextDealBreakers });
  }

  function editItem(i, text) {
    update(
      items.map((m, j) => (j === i ? text : m)),
      dealBreakers.map((d) => (d === items[i] ? text : d))
    );
  }

  function removeItem(i) {
    update(
      items.filter((_, j) => j !== i),
      dealBreakers.filter((d) => d !== items[i])
    );
  }

  function setDealBreaker(item, on) {
    update(items, on ? [...dealBreakers, item] : dealBreakers.filter((d) => d !== item));
  }

  function setYears(value) {
    const years = value === "" ? null : Number(value);
    const valid = years > 0 ? years : null;
    onChange({
      ...analysis,
      min_experience_years: valid,
      experience_requirement: valid ? `Minimum ${valid} years of relevant experience` : null,
    });
  }

  function setMaxYears(value) {
    const years = value === "" ? null : Number(value);
    onChange({ ...analysis, max_experience_years: years > 0 ? years : null });
  }

  return (
    <>
      <p className="muted small">
        Fix the wording, remove what does not matter or add what is missing. A missing must-have is a warning; a
        missing <strong>deal-breaker</strong> makes the candidate Not Suitable whatever the score. The AI ticks a
        required degree or license: untick it if the role can do without.
      </p>

      <div className="years-grid">
        <label className="field">
          <span>Minimum years of experience</span>
          <input
            type="number"
            min="0"
            step="0.5"
            className="text-input"
            placeholder="None"
            value={analysis.min_experience_years ?? ""}
            onChange={(e) => setYears(e.target.value)}
          />
        </label>
        <label className="field" title="Candidates with more than 3 years above this are flagged Overqualified">
          <span>Maximum years (role level)</span>
          <input
            type="number"
            min="0"
            step="0.5"
            className="text-input"
            placeholder="No limit"
            value={analysis.max_experience_years ?? ""}
            onChange={(e) => setMaxYears(e.target.value)}
          />
        </label>
      </div>
      <p className="muted small">More than 3 years above the maximum is flagged Overqualified and capped at Suitable.</p>

      <ul className="edit-list">
        {items.map((item, i) => (
          <li key={i} className={`edit-row${dealBreakers.includes(item) ? " is-deal-breaker" : ""}`}>
            <textarea
              className="text-input edit-input"
              rows={1}
              value={item}
              aria-label={`Must-have ${i + 1}`}
              onChange={(e) => editItem(i, e.target.value)}
            />
            <label className="toggle">
              <input
                type="checkbox"
                checked={dealBreakers.includes(item)}
                onChange={(e) => setDealBreaker(item, e.target.checked)}
                disabled={!item.trim()}
              />
              <span className="toggle-track" aria-hidden="true" />
              Deal-breaker
            </label>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Remove ${item || `must-have ${i + 1}`}`}
              onClick={() => removeItem(i)}
            >
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
                <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      {!items.length && <p className="muted small">No must-haves: candidates are ranked by score only.</p>}

      <button
        type="button"
        className="btn ghost"
        onClick={() => update([...items, ""])}
        disabled={items.length >= MAX_MUST_HAVES}
      >
        + Add must-have
      </button>
    </>
  );
}
