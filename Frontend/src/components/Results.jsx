import { Fragment, useMemo, useState } from "react";
import { CATEGORIES, CRITERIA, categoryClass, categoryRank } from "../categories.js";
import { downloadCsv } from "../export.js";

const needsLook = (r) => r.status === "ok" && (r.unverified_deal_breakers?.length > 0 || !!r.overqualified);

export default function Results({ results, running, progress, timing, retryCount, onRetry }) {
  const [filter, setFilter] = useState("All");
  const [expanded, setExpanded] = useState(null);

  const sorted = useMemo(
    () =>
      // within a category, candidates at the role's level come before overqualified ones, then by score
      [...results].sort(
        (a, b) =>
          categoryRank(a) - categoryRank(b) ||
          Number(!!a.overqualified) - Number(!!b.overqualified) ||
          (b.score ?? -1) - (a.score ?? -1)
      ),
    [results]
  );

  const counts = useMemo(() => {
    const c = { All: sorted.length, Error: 0, Look: 0 };
    CATEGORIES.forEach((cat) => (c[cat.name] = 0));
    sorted.forEach((r) => {
      if (r.status === "ok") c[r.category]++;
      else c.Error++;
      if (needsLook(r)) c.Look++;
    });
    return c;
  }, [sorted]);

  const scores = sorted.filter((r) => r.status === "ok").map((r) => r.score);
  const top = scores.length ? Math.max(...scores) : null;
  const average = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;

  const visible = sorted.filter((r) =>
    filter === "All"
      ? true
      : filter === "Error"
        ? r.status !== "ok"
        : filter === "Look"
          ? needsLook(r)
          : r.category === filter
  );

  const toggleFilter = (name) => setFilter((f) => (f === name ? "All" : name));
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <>
      <div className="kpis">
        <div className="kpi kpi-primary">
          <span className="kpi-label">{running ? "Screening" : "Screened"}</span>
          <span className="kpi-value">
            {running ? `${progress.done}/${progress.total}` : counts.All}
          </span>
          <span className="kpi-sub">
            {running
              ? `${percent}% done`
              : timing?.seconds
                ? `in ${formatDuration(timing.seconds)} · ${counts.Error} error${counts.Error === 1 ? "" : "s"}`
                : `${counts.Error} error${counts.Error === 1 ? "" : "s"}`}
          </span>
          {running && (
            <span className="kpi-progress" aria-label="Screening progress">
              <span style={{ width: `${percent}%` }} />
            </span>
          )}
        </div>
        {CATEGORIES.map((cat) => {
          const share = counts.All ? (counts[cat.name] / counts.All) * 100 : 0;
          return (
            <button
              type="button"
              key={cat.name}
              className={`kpi kpi-filter ${cat.className}${filter === cat.name ? " selected" : ""}`}
              onClick={() => toggleFilter(cat.name)}
              aria-pressed={filter === cat.name}
              title={cat.range}
            >
              <span className="kpi-label">{cat.name}</span>
              <span className="kpi-value">{counts[cat.name]}</span>
              <span className="kpi-bar" aria-hidden="true">
                <span style={{ width: `${share}%` }} />
              </span>
            </button>
          );
        })}
        <div className="kpi">
          <span className="kpi-label">Top score</span>
          <span className="kpi-value">{top == null ? "—" : `${top}%`}</span>
          <span className="kpi-sub">{average == null ? "No scores yet" : `average ${average}%`}</span>
        </div>
      </div>

      <section className="card results-card">
        <div className="results-toolbar">
          <div className="filters" role="group" aria-label="Filter candidates">
            <button type="button" className={`filter${filter === "All" ? " active" : ""}`} onClick={() => setFilter("All")}>
              All {counts.All}
            </button>
            {CATEGORIES.filter((cat) => counts[cat.name] > 0).map((cat) => (
              <button
                type="button"
                key={cat.name}
                className={`filter ${cat.className}${filter === cat.name ? " active" : ""}`}
                onClick={() => toggleFilter(cat.name)}
              >
                {cat.name} {counts[cat.name]}
              </button>
            ))}
            {counts.Look > 0 && (
              <button
                type="button"
                className={`filter${filter === "Look" ? " active" : ""}`}
                onClick={() => toggleFilter("Look")}
                title="Overqualified, or a deal-breaker the AI could not confirm"
              >
                Needs a look {counts.Look}
              </button>
            )}
            {counts.Error > 0 && (
              <button
                type="button"
                className={`filter cat-error${filter === "Error" ? " active" : ""}`}
                onClick={() => toggleFilter("Error")}
              >
                Could not process {counts.Error}
              </button>
            )}
          </div>
          <div className="toolbar-actions">
            {retryCount > 0 && (
              <button type="button" className="btn secondary" onClick={onRetry} disabled={running}>
                Retry {retryCount} failed
              </button>
            )}
            <button type="button" className="btn secondary" onClick={() => downloadCsv(sorted)} disabled={running || !results.length}>
              Export to Excel (CSV)
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="results">
            <thead>
              <tr>
                <th>#</th>
                <th>Candidate</th>
                <th>Score</th>
                <th>Category</th>
                <th className="hide-sm">Experience</th>
                <th>
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const rank = sorted.indexOf(r) + 1;
                const isOpen = expanded === r.id;
                const warnings = r.failed_must_haves?.filter((m) => !r.failed_deal_breakers?.includes(m)) || [];
                const name = r.status === "ok" ? r.candidate_name : r.file_name;
                return (
                  <Fragment key={r.id}>
                    <tr className={`${isOpen ? "open" : ""}${r.status === "ok" ? " clickable" : ""}`} onClick={() => r.status === "ok" && setExpanded(isOpen ? null : r.id)}>
                      <td className="rank">{rank}</td>
                      <td>
                        <div className="cand">
                          <span className={`avatar ${r.status === "ok" ? categoryClass(r.category) : "cat-error"}`} aria-hidden="true">
                            {initials(name)}
                          </span>
                          <div className="cand-text">
                            <div className="cand-name">{name}</div>
                            <div className="muted small">{r.status === "ok" ? r.current_title || r.file_name : r.error}</div>
                          </div>
                        </div>
                      </td>
                      <td>{r.status === "ok" ? <ScoreRing score={r.score} category={r.category} /> : "—"}</td>
                      <td>
                        <span className={`badge ${r.status === "ok" ? categoryClass(r.category) : "cat-error"}`}>
                          {r.status === "ok" ? r.category : "Error"}
                        </span>
                        <div className="flags">
                          {r.failed_deal_breakers?.length > 0 && (
                            <span className="flag flag-bad">Missing deal-breaker: {r.failed_deal_breakers.join(", ")}</span>
                          )}
                          {r.unverified_deal_breakers?.length > 0 && (
                            <span className="flag flag-check">Check manually: {r.unverified_deal_breakers.join(", ")}</span>
                          )}
                          {warnings.length > 0 && <span className="flag flag-warn">Missing: {warnings.join(", ")}</span>}
                          {r.overqualified && <span className="flag">Overqualified: {r.overqualified}</span>}
                        </div>
                      </td>
                      <td className="hide-sm">
                        {r.relevant_experience_years != null ? (
                          <>
                            <div>{r.relevant_experience_years} yrs relevant</div>
                            <div className="muted small">{r.total_experience_years} yrs total</div>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="chevron">
                        {r.status === "ok" && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Hide" : "Show"} details for ${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpanded(isOpen ? null : r.id);
                            }}
                          >
                            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className={isOpen ? "chevron-up" : ""}>
                              <path d="M3 5 L7 9 L11 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                            </svg>
                          </button>
                        )}
                      </td>
                    </tr>
                    {isOpen && r.status === "ok" && (
                      <tr className="details-row">
                        <td colSpan={6}>
                          <Details r={r} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {running && (
                <tr>
                  <td colSpan={6} className="muted center pending-row">
                    <span className="spinner" aria-hidden="true" /> Screening the remaining resumes…
                  </td>
                </tr>
              )}
              {!running && !visible.length && (
                <tr>
                  <td colSpan={6} className="muted center pending-row">
                    No candidates in this group.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function ScoreRing({ score, category }) {
  const r = 15;
  const length = 2 * Math.PI * r;
  return (
    <div className="score">
      <svg aria-hidden="true" width="40" height="40" viewBox="0 0 40 40" className={`ring ring-${categoryClass(category)}`}>
        <circle cx="20" cy="20" r={r} className="ring-track" />
        <circle
          cx="20"
          cy="20"
          r={r}
          className="ring-fill"
          strokeDasharray={`${(score / 100) * length} ${length}`}
          transform="rotate(-90 20 20)"
        />
      </svg>
      <strong>{score}%</strong>
    </div>
  );
}

function Details({ r }) {
  return (
    <div className="details">
      <p className="summary-text">{r.summary}</p>

      <div className="contact muted small">
        {r.email && <span>{r.email}</span>}
        {r.phone && <span>{r.phone}</span>}
        <span>{r.file_name}</span>
        {r.ai_model && <span>Rated by {r.ai_model}</span>}
      </div>

      <div className="details-cols">
        {r.must_haves?.length > 0 && (
          <div className="details-block">
            <h4>Must-have check</h4>
            <ul className="checklist">
              {r.must_haves.map((m) => (
                <li
                  key={m.requirement}
                  className={m.met === false ? (m.deal_breaker ? "fail" : "warn") : m.met ? "pass" : "unknown"}
                >
                  <span className="check-icon" aria-label={m.met === false ? "Missing" : m.met ? "Met" : "Check manually"}>
                    {m.met === false ? "✗" : m.met ? "✓" : "?"}
                  </span>
                  <div>
                    <div>
                      {m.requirement}
                      {m.deal_breaker && <span className="tag-deal-breaker">Deal-breaker</span>}
                    </div>
                    {m.evidence && <div className="muted small evidence">{m.evidence}</div>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="details-block">
          <h4>Score breakdown</h4>
          <div className="breakdown">
            {CRITERIA.map(({ key, label }) => {
              const { rating, weight } = r.breakdown[key];
              return (
                <div key={key} className="breakdown-item">
                  <div className="breakdown-label">
                    <span>
                      {label} <span className="muted">({weight}%)</span>
                    </span>
                    <strong>{rating}/10</strong>
                  </div>
                  <div className="bar">
                    <div className="bar-fill" style={{ width: `${rating * 10}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {r.positions.length > 0 && (
            <>
              <h4 className="spaced">Work history (calculated to today)</h4>
              <ul className="history">
                {r.positions.map((p) => (
                  <li key={`${p.title}-${p.period}`} className={p.relevant ? "" : "not-relevant"}>
                    <span>
                      {p.title}
                      {p.company && <span className="muted">, {p.company}</span>}
                    </span>
                    <span className="muted small">
                      {p.period} · {p.years} yrs{p.relevant ? "" : " · not relevant"}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <div className="details-grid">
        <List title="Matched skills" items={r.matched_skills} chip="chip-good" />
        <List title="Missing skills" items={r.missing_skills} chip="chip-bad" />
        <List title="Strengths" items={r.strengths} />
        <List title="Concerns" items={r.concerns} />
      </div>
    </div>
  );
}

function List({ title, items, chip }) {
  return (
    <div className="details-block">
      <h4>{title}</h4>
      {!items?.length ? (
        <p className="muted small">None noted</p>
      ) : chip ? (
        <div className="chips">
          {items.map((item) => (
            <span key={item} className={`chip ${chip}`}>
              {item}
            </span>
          ))}
        </div>
      ) : (
        <ul className="bullets">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function initials(name) {
  const words = (name || "?").replace(/\.[a-z]+$/i, "").replace(/^\d+\s*-\s*/, "").split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] || "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

function formatDuration(seconds) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  return `${(seconds / 60).toFixed(1)} min`;
}
