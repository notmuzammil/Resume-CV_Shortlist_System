import { useCallback, useEffect, useRef, useState } from "react";
import { analyzeJd, getHealth, screenResumes } from "./api.js";
import { sortResults } from "./categories.js";
import { downloadCsv } from "./export.js";
import JdInput from "./components/JdInput.jsx";
import JdSummary from "./components/JdSummary.jsx";
import ModelSelect, { initialModel } from "./components/ModelSelect.jsx";
import ResumeUpload from "./components/ResumeUpload.jsx";
import Results from "./components/Results.jsx";

const LOGO_LIGHT = `${import.meta.env.BASE_URL}brand/logo-light.png`;

const TABS = [
  { id: "setup", label: "Job and resumes" },
  { id: "requirements", label: "Requirements" },
  { id: "shortlist", label: "Shortlist" },
];

export default function App() {
  const [health, setHealth] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [llm, setLlm] = useState(null);
  const [tab, setTab] = useState("setup");
  const [jdMode, setJdMode] = useState("file");
  const [jdFile, setJdFile] = useState(null);
  const [jdText, setJdText] = useState("");
  const [resumes, setResumes] = useState([]);
  const [results, setResults] = useState([]);
  const [jdAnalysis, setJdAnalysis] = useState(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [timing, setTiming] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  // requirements as they were when "Edit requirements" was pressed; the shortlist stays until a new run
  const [editing, setEditing] = useState(null);
  const tabRefs = useRef({});

  const loadHealth = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await getHealth();
      setHealth(data);
      setLlm((current) => initialModel(data, current));
    } catch {
      setHealth({ status: "down" });
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    setJdAnalysis(null);
    setResults([]);
    setEditing(null);
    setTab("setup");
  }, [jdMode, jdFile, jdText]);

  const maxResumes = health?.max_resumes || 20;
  const hasJd = jdMode === "file" ? !!jdFile : jdText.trim().length >= 50;
  const busy = analyzing || running;
  const reviewing = !!jdAnalysis && !running && (!results.length || !!editing);
  const changed = !!editing && JSON.stringify(editing) !== JSON.stringify(jdAnalysis);
  const done = {
    setup: !!jdAnalysis,
    requirements: results.length > 0 || running,
    shortlist: results.length > 0 && !running,
  };

  async function handleAnalyze() {
    setError("");
    setResults([]);
    setJdAnalysis(null);
    setAnalyzing(true);
    setTab("requirements");
    try {
      setJdAnalysis(await analyzeJd({ jdFile: jdMode === "file" ? jdFile : null, jdText, llm }));
    } catch (err) {
      setError(err.message);
      setTab("setup");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleScreen() {
    setError("");
    setResults([]);
    setEditing(null);
    setProgress({ done: 0, total: resumes.length });
    setTiming({ started: Date.now(), seconds: null });
    setRunning(true);
    setTab("shortlist");
    try {
      await screenResumes(
        {
          jdFile: jdMode === "file" ? jdFile : null,
          jdText,
          llm,
          resumes,
          jdAnalysis: {
            ...jdAnalysis,
            must_haves: jdAnalysis.must_haves.map((m) => m.trim()).filter(Boolean),
            // trimmed the same way, or an edited deal-breaker with a stray space no longer matches its must-have
            deal_breakers: jdAnalysis.deal_breakers.map((d) => d.trim()).filter(Boolean),
          },
        },
        (event) => {
          if (event.type === "start") setProgress({ done: 0, total: event.total });
          if (event.type === "jd") setJdAnalysis(event.data);
          if (event.type === "error") setError(event.message);
          if (event.type === "result") {
            setResults((prev) => [...prev, event.data]);
            setProgress((p) => ({ ...p, done: p.done + 1 }));
          }
        }
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
      setTiming((t) => (t ? { ...t, seconds: (Date.now() - t.started) / 1000 } : t));
    }
  }

  const retryable = results.filter(
    (r) => r.status !== "ok" && r.error?.startsWith("AI evaluation failed") && resumes[r.id]?.name === r.file_name
  );

  async function handleRetry() {
    setError("");
    setProgress({ done: 0, total: retryable.length });
    setRunning(true);
    try {
      await screenResumes(
        {
          jdFile: jdMode === "file" ? jdFile : null,
          jdText,
          llm,
          resumes: retryable.map((r) => resumes[r.id]),
          jdAnalysis,
          ids: retryable.map((r) => r.id),
        },
        (event) => {
          if (event.type === "error") setError(event.message);
          if (event.type === "result") {
            setResults((prev) => prev.map((r) => (r.id === event.data.id ? event.data : r)));
            setProgress((p) => ({ ...p, done: p.done + 1 }));
          }
        }
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  // the current shortlist stays visible until the user screens again (or cancels the edit)
  function editRequirements() {
    if (!editing) setEditing(jdAnalysis);
    setTab("requirements");
  }

  function cancelEdit() {
    setJdAnalysis(editing);
    setEditing(null);
    setTab("shortlist");
  }

  // arrow keys move between tabs (WAI-ARIA tabs pattern)
  function onTabKey(e) {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const id = TABS[(next + TABS.length) % TABS.length].id;
    setTab(id);
    tabRefs.current[id]?.focus();
  }

  const goTo = (id) => () => setTab(id);
  const resumeWord = `${resumes.length} resume${resumes.length === 1 ? "" : "s"}`;

  const panel = {
    setup: {
      title: "Job and resumes",
      hint: !hasJd
        ? `Add a job description and up to ${maxResumes} resumes (PDF, DOCX or TXT).`
        : jdAnalysis
          ? "The job description is read. Next, check the requirements."
          : !llm
            ? "No AI method is online. Pick one from the menu at the top right."
            : "The AI reads the job description first, so you can check it before screening.",
      actions: jdAnalysis ? (
        <button type="button" className="btn primary" onClick={goTo("requirements")}>
          Next: requirements
        </button>
      ) : (
        <button type="button" className="btn primary" onClick={handleAnalyze} disabled={!llm || !hasJd || busy}>
          {analyzing ? "Reading…" : "Read job description"}
        </button>
      ),
    },
    requirements: {
      title: "Requirements",
      hint: analyzing
        ? "Reading the job description…"
        : !jdAnalysis
          ? ""
          : !reviewing
            ? "These requirements were used for the current shortlist."
            : editing
              ? "Change the requirements, then screen again. The current shortlist stays until then."
              : resumes.length
                ? `Check what the AI read, then screen the ${resumeWord}.`
                : "Check what the AI read. Add resumes in Job and resumes to screen them.",
      actions: reviewing ? (
        <>
          {editing && (
            <button type="button" className="btn secondary" onClick={cancelEdit}>
              Cancel
            </button>
          )}
          <button
            type="button"
            className="btn accent"
            onClick={handleScreen}
            disabled={!llm || !resumes.length || busy || (editing && !changed)}
            title={editing && !changed ? "Change a requirement first" : undefined}
          >
            {editing ? "Screen again" : `Shortlist ${resumeWord}`}
          </button>
        </>
      ) : jdAnalysis && !analyzing ? (
        <button type="button" className="btn secondary" onClick={editRequirements} disabled={running}>
          Edit requirements
        </button>
      ) : null,
    },
    shortlist: {
      title: "Shortlist",
      hint: running
        ? `Screening ${progress.done} of ${progress.total}…`
        : changed
          ? "You changed the requirements. This shortlist is from the old ones until you screen again."
          : results.length
            ? "Click a candidate for the evidence, or open their resume."
            : "",
      actions: (
        <>
          {retryable.length > 0 && (
            <button type="button" className="btn secondary" onClick={handleRetry} disabled={running || changed}>
              Retry {retryable.length} failed
            </button>
          )}
          {(results.length > 0 || running) && (
            <>
              <button type="button" className="btn secondary" onClick={editRequirements} disabled={running}>
                Edit requirements
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => downloadCsv(sortResults(results))}
                disabled={running || !results.length}
              >
                Export CSV
              </button>
            </>
          )}
        </>
      ),
    },
  }[tab];

  return (
    <div className="app">
      <header className="topbar">
        <div className="bar-inner">
          <div className="brand">
            <img src={LOGO_LIGHT} alt="Sapphire Consulting Services" width="203" height="51" />
            <span className="brand-divider" aria-hidden="true" />
            <span className="brand-app">AI Resume Screening</span>
          </div>
          {health?.status === "ok" && health.providers?.length ? (
            <ModelSelect
              providers={health.providers}
              value={llm}
              onChange={setLlm}
              disabled={busy}
              onRefresh={loadHealth}
              refreshing={refreshing}
            />
          ) : (
            <StatusPill health={health} />
          )}
        </div>
      </header>

      <nav className="tabbar" aria-label="Steps">
        <div className="bar-inner">
          <div className="tabs" role="tablist" aria-label="Steps" onKeyDown={onTabKey}>
            {TABS.map((t, i) => (
              <button
                key={t.id}
                ref={(el) => (tabRefs.current[t.id] = el)}
                type="button"
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls="panel"
                tabIndex={tab === t.id ? 0 : -1}
                className={`tab${tab === t.id ? " active" : ""}`}
                onClick={() => setTab(t.id)}
              >
                <span className={`tab-mark${done[t.id] ? " done" : ""}`} aria-hidden="true">
                  {done[t.id] ? <CheckIcon /> : i + 1}
                </span>
                {t.label}
              </button>
            ))}
          </div>
          {jdAnalysis && (
            <span className="job-chip" title={jdAnalysis.job_title}>
              {jdAnalysis.job_title}
            </span>
          )}
        </div>
      </nav>

      <main className="content">
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}

        <section id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="panel">
          <div className="panel-head">
            <div>
              <h1>{panel.title}</h1>
              {panel.hint && <p>{panel.hint}</p>}
            </div>
            {panel.actions && <div className="panel-actions">{panel.actions}</div>}
          </div>

          {tab === "setup" && (
            <div className="grid-2">
              <JdInput
                mode={jdMode}
                onModeChange={setJdMode}
                file={jdFile}
                onFileChange={setJdFile}
                text={jdText}
                onTextChange={setJdText}
                disabled={busy}
              />
              <ResumeUpload files={resumes} onChange={setResumes} maxFiles={maxResumes} disabled={running} />
            </div>
          )}

          {tab === "requirements" &&
            (analyzing ? (
              <Loading text="Reading the job description…" />
            ) : jdAnalysis ? (
              <JdSummary analysis={jdAnalysis} editable={reviewing} onChange={setJdAnalysis} />
            ) : (
              <Empty
                title="No job description read yet"
                text="Add one in Job and resumes and press Read job description."
                action={
                  <button type="button" className="btn secondary" onClick={goTo("setup")}>
                    Go to Job and resumes
                  </button>
                }
              />
            ))}

          {tab === "shortlist" &&
            (results.length || running ? (
              <Results results={results} files={resumes} running={running} progress={progress} timing={timing} />
            ) : (
              <Empty
                title="No shortlist yet"
                text={jdAnalysis ? "Check the requirements, then press Shortlist." : "Start with the job description and resumes."}
                action={
                  <button type="button" className="btn secondary" onClick={goTo(jdAnalysis ? "requirements" : "setup")}>
                    {jdAnalysis ? "Go to Requirements" : "Go to Job and resumes"}
                  </button>
                }
              />
            ))}
        </section>
      </main>

      <footer className="footer">
        <div className="bar-inner">
          <span>Sapphire Consulting Services</span>
          <span>AI gives a first ranking. Read the top CVs before deciding.</span>
        </div>
      </footer>
    </div>
  );
}

function Empty({ title, text, action }) {
  return (
    <div className="card empty">
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}

function Loading({ text }) {
  return (
    <div className="card loading">
      <span className="spinner" aria-hidden="true" />
      {text}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12">
      <path d="M2.5 6.2 L5 8.5 L9.5 3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function StatusPill({ health }) {
  if (!health) return <span className="pill">Connecting…</span>;
  if (health.status !== "ok") return <span className="pill pill-bad">Backend offline</span>;
  return <span className="pill pill-warn">AI model not configured</span>;
}
