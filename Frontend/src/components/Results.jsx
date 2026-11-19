import { Fragment, useMemo, useState } from "react";
import { CATEGORIES, CRITERIA, categoryClass, sortResults } from "../categories.js";
import ResumeViewer, { DocIcon, evidenceRanges } from "./ResumeViewer.jsx";

const needsLook = (r) => r.status === "ok" && (r.unverified_deal_breakers?.length > 0 || !!r.overqualified);

const FILTER_LABEL = { All: "All candidates", Look: "Needs a look", Error: "Could not process" };

export default function Results({ results, files = [], running, progress, timing }) {
  const [filter, setFilter] = useState("All");
  const [expanded, setExpanded] = useState(null);
  // the resume panel: which candidate (by id) and, when opened from a must-have, which one to jump to
  const [viewing, setViewing] = useState(null);

  // the uploaded file behind a result; null once the upload list has changed
  const fileFor = (r) => (files[r.id]?.name === r.file_name ? files[r.id] : null);
  const viewable = (r) => !!r.resume_text || !!fileFor(r);

  const sorted = useMemo(() => sortResults(results), [results]);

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
    filter === "All" ? true : filter === "Error" ? r.status !== "ok" : filter === "Look" ? needsLook(r) : r.category === filter
  );

  // the panel steps through the candidates in the order the table shows them
  const viewList = visible.filter(viewable).map((r) => ({ result: r, file: fileFor(r) }));
  const viewIndex = viewing ? viewList.findIndex((e) => e.result.id === viewing.id) : -1;
  const view = (r, quote = null) => setViewing({ id: r.id, quote });

  const toggle = (name) => setFilter((f) => (f === name ? "All" : name));
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="results-layout">
      <div className="kpis">
        <div className="kpi kpi-primary">
          <span className="kpi-label">{running ? "Screening" : "Screened"}</span>
          <span className="kpi-value">{running ? `${progress.done}/${progress.total}` : counts.All}</span>
          {running ? (
            <span className="kpi-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${percent}%` }} />
            </span>
          ) : (
            <span className="kpi-sub">
              {timing?.seconds ? `in ${formatDuration(timing.seconds)}` : ""}
              {counts.Error ? ` · ${counts.Error} failed` : ""}
            </span>
          )}
        </div>
        {CATEGORIES.map((cat) => (
          <button
            type="button"
            key={cat.name}
            className={`kpi kpi-filter ${cat.className}${filter === cat.name ? " selected" : ""}`}
            onClick={() => toggle(cat.name)}
            aria-pressed={filter === cat.name}
            title={`${cat.range}. Click to show only these.`}
          >
            <span className="kpi-label">
              <span className="kpi-dot" aria-hidden="true" />
              {cat.name}
            </span>
            <span className="kpi-value">{counts[cat.name]}</span>
          </button>
        ))}
        <div className="kpi">
          <span className="kpi-label">Top score</span>
          <span className="kpi-value">{top == null ? "—" : `${top}%`}</span>
          <span className="kpi-sub">{average == null ? "" : `avg ${average}%`}</span>
        </div>
      </div>

      <section className="card table-card">
        <div className="table-toolbar">
          <span className="table-title">
            {FILTER_LABEL[filter] || filter} <span className="muted">· {visible.length}</span>
          </span>
          <div className="toolbar-filters">
            {counts.Look > 0 && (
              <button
                type="button"
                className={`chip-btn${filter === "Look" ? " active" : ""}`}
                onClick={() => toggle("Look")}
                title="Overqualified, or a deal-breaker to check manually"
              >
                Needs a look · {counts.Look}
              </button>
            )}
            {counts.Error > 0 && (
              <button type="button" className={`chip-btn${filter === "Error" ? " active" : ""}`} onClick={() => toggle("Error")}>
                Could not process · {counts.Error}
              </button>
            )}
            {filter !== "All" && (
              <button type="button" className="link-btn" onClick={() => setFilter("All")}>
                Show all
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table className="results">
            <thead>
              <tr>
                <th className="col-rank">#</th>
                <th>Candidate</th>
                <th className="col-score">Score</th>
                <th>Result</th>
                <th className="col-exp hide-sm">Experience</th>
                <th className="col-open">
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const rank = sorted.indexOf(r) + 1;
                const isOpen = expanded === r.id;
                const ok = r.status === "ok";
                const warnings = r.failed_must_haves?.filter((m) => !r.failed_deal_breakers?.includes(m)) || [];
                const name = ok ? r.candidate_name : r.file_name;
                const open = () => ok && setExpanded(isOpen ? null : r.id);
                return (
                  <Fragment key={r.id}>
                    <tr className={`${isOpen ? "open" : ""}${ok ? " clickable" : ""}`} onClick={open}>
                      <td className="col-rank">{rank}</td>
                      <td>
                        <div className="cand">
                          <span className={`avatar ${ok ? categoryClass(r.category) : "cat-error"}`} aria-hidden="true">
                            {initials(name)}
                          </span>
                          <div className="cand-text">
                            <div className="cand-name">{name}</div>
                            <div className="cand-sub">{ok ? r.current_title || r.file_name : r.error}</div>
                          </div>
                        </div>
                      </td>
                      <td className="col-score">{ok ? <ScoreRing score={r.score} category={r.category} /> : "—"}</td>
                      <td>
                        <span className={`badge ${ok ? categoryClass(r.category) : "cat-error"}`}>{ok ? r.category : "Error"}</span>
                        <Flags r={r} warnings={warnings} />
                      </td>
                      <td className="col-exp hide-sm">
                        {r.relevant_experience_years != null ? (
                          <>
                            <div>{r.relevant_experience_years} yrs relevant</div>
                            <div className="cand-sub">{r.total_experience_years} yrs total</div>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="col-open">
                        {viewable(r) && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`View resume of ${name}`}
                            title="View resume"
                            onClick={(e) => {
                              e.stopPropagation();
                              view(r);
                            }}
                          >
                            <DocIcon />
                          </button>
                        )}
                        {ok && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Hide" : "Show"} details for ${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              open();
                            }}
                          >
                            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className={isOpen ? "chevron-up" : ""}>
                              <path d="M3 5 L7 9 L11 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                            </svg>
                          </button>
                        )}
                      </td>
                    </tr>
                    {isOpen && ok && (
                      <tr className="details-row">
                        <td colSpan={6}>
                          <Details r={r} onView={(quote) => view(r, quote)} canView={viewable(r)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {running && (
                <tr>
                  <td colSpan={6} className="pending-row">
                    <span className="spinner" aria-hidden="true" /> Screening the remaining resumes…
                  </td>
                </tr>
              )}
              {!running && !visible.length && (
                <tr>
                  <td colSpan={6} className="pending-row">
                    No candidates here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {viewIndex >= 0 && (
        <ResumeViewer
          entries={viewList}
          index={viewIndex}
          quote={viewing.quote}
          onIndex={(i) => setViewing({ id: viewList[i].result.id, quote: null })}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

// short flags under the category; the full wording is in the tooltip and the details
function Flags({ r, warnings }) {
  const flags = [];
  if (r.failed_deal_breakers?.length) flags.push(["bad", "Missing deal-breaker", r.failed_deal_breakers.join(", ")]);
  if (r.unverified_deal_breakers?.length) flags.push(["check", "Check manually", r.unverified_deal_breakers.join(", ")]);
  if (warnings.length) flags.push(["warn", `Missing ${warnings.length} must-have${warnings.length === 1 ? "" : "s"}`, warnings.join(", ")]);
  if (r.overqualified) flags.push(["neutral", "Overqualified", r.overqualified]);
  if (!flags.length) return null;
  return (
    <div className="flags">
      {flags.map(([tone, label, detail]) => (
        <span key={label} className={`flag flag-${tone}`} title={detail}>
          {label}
        </span>
      ))}
    </div>
  );
}

function ScoreRing({ score, category }) {
  const r = 13;
  const length = 2 * Math.PI * r;
  return (
    <div className="score">
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" className={`ring ring-${categoryClass(category)}`}>
        <circle cx="17" cy="17" r={r} className="ring-track" />
        <circle cx="17" cy="17" r={r} className="ring-fill" strokeDasharray={`${(score / 100) * length} ${length}`} transform="rotate(-90 17 17)" />
      </svg>
      <strong>{score}%</strong>
    </div>
  );
}

function Details({ r, onView, canView }) {
  const quoted = useMemo(() => new Set(evidenceRanges(r).items.map((e) => e.requirement)), [r]);
  return (
    <div className="details">
      <div className="details-top">
        <p className="summary-text">{r.summary}</p>
        {canView && (
          <button type="button" className="btn secondary small-btn" onClick={() => onView(null)}>
            <DocIcon /> View resume
          </button>
        )}
      </div>

      <div className="contact">
        {r.email && <span>{r.email}</span>}
        {r.phone && <span>{r.phone}</span>}
        <span>{r.file_name}</span>
        {r.ai_model && <span>Rated by {r.ai_model}</span>}
      </div>

      <div className="details-cols">
        {r.must_haves?.length > 0 && (
          <div>
            <h4>Must-have check</h4>
            <ul className="checklist">
              {r.must_haves.map((m) => (
                <li key={m.requirement} className={m.met === false ? (m.deal_breaker ? "fail" : "warn") : m.met ? "pass" : "unknown"}>
                  <span className="check-icon" aria-label={m.met === false ? "Missing" : m.met ? "Met" : "Check manually"}>
                    {m.met === false ? "✗" : m.met ? "✓" : "?"}
                  </span>
                  <div className="check-text">
                    <div>
                      {m.requirement}
                      {m.deal_breaker && <span className="tag-deal-breaker">Deal-breaker</span>}
                    </div>
                    {m.evidence && (
                      <div className="evidence">
                        {m.evidence}
                        {quoted.has(m.requirement) && (
                          <button type="button" className="link-btn show-in-cv" onClick={() => onView(m.requirement)}>
                            Show in CV
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <h4>Score breakdown</h4>
          <div className="breakdown">
            {CRITERIA.map(({ key, label }) => {
              const { rating, weight } = r.breakdown[key];
              return (
                <div key={key} className="breakdown-item">
                  <div className="breakdown-label">
                    <span>
                      {label} <span className="muted">· {weight}%</span>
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
              <h4 className="spaced">Work history</h4>
              <ul className="history">
                {r.positions.map((p) => (
                  <li key={`${p.title}-${p.period}`} className={p.relevant ? "" : "not-relevant"}>
                    <span className="history-title">
                      {p.title}
                      {p.company && <span className="muted">, {p.company}</span>}
                    </span>
                    <span className="history-meta">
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
    <div>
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
