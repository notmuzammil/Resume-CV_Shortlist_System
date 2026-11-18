import { useCallback, useEffect, useState } from "react";
import { analyzeJd, getHealth, screenResumes } from "./api.js";
import JdInput from "./components/JdInput.jsx";
import JdSummary from "./components/JdSummary.jsx";
import ModelSelect, { initialModel } from "./components/ModelSelect.jsx";
import ResumeUpload from "./components/ResumeUpload.jsx";
import Results from "./components/Results.jsx";

const LOGO_LIGHT = `${import.meta.env.BASE_URL}brand/logo-light.png`;

const STEPS = [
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
    setTab("setup");
  }, [jdMode, jdFile, jdText]);

  const maxResumes = health?.max_resumes || 20;
  const hasJd = jdMode === "file" ? !!jdFile : jdText.trim().length >= 50;
  const busy = analyzing || running;
  const reviewing = !!jdAnalysis && !results.length && !running;
  const available = {
    setup: true,
    requirements: !!jdAnalysis || analyzing,
    shortlist: results.length > 0 || running,
  };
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

  function editRequirements() {
    setResults([]);
    setTiming(null);
    setTab("requirements");
  }

  const meta = jdAnalysis
    ? [jdAnalysis.department, jdAnalysis.seniority, jdAnalysis.experience_requirement].filter(Boolean).join(" · ")
    : "";

  return (
    <div className="app">
      <header className="hero">
        {/* decoration is clipped on its own layer, so the AI method menu can open over the page */}
        <div className="hero-bg" aria-hidden="true">
          <svg className="hero-wave" viewBox="0 0 1440 48" preserveAspectRatio="none">
            <path d="M0 48 L0 30 C 420 56, 860 0, 1440 22 L1440 48 Z" />
          </svg>
        </div>
        <div className="hero-inner">
          <div className="hero-bar">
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
          <div className="hero-title">
            <h1>{jdAnalysis?.job_title || "Find the right candidates, faster"}</h1>
            <p>
              {meta ||
                `Add a job description and up to ${maxResumes} resumes. The AI reads every word, checks the must-haves and ranks each candidate with the evidence behind it.`}
            </p>
          </div>
        </div>
      </header>

      <main className="content">
        <nav className="steps" aria-label="Steps">
          {STEPS.map((step, i) => (
            <button
              key={step.id}
              type="button"
              className={`step${tab === step.id ? " active" : ""}${done[step.id] && tab !== step.id ? " done" : ""}`}
              aria-current={tab === step.id ? "step" : undefined}
              onClick={() => setTab(step.id)}
              disabled={!available[step.id]}
            >
              <span className="step-mark" aria-hidden="true">
                {done[step.id] && tab !== step.id ? <CheckIcon /> : i + 1}
              </span>
              {step.label}
            </button>
          ))}
        </nav>

        {error && (
          <div className="alert" role="alert">
            <strong>Something went wrong.</strong> {error}
          </div>
        )}
        {health?.status === "ok" && !llm && (
          <div className="alert alert-warn">
            <strong>No AI method is online.</strong> Open the AI method menu at the top right to see what each one
            needs, then press "Check again".
          </div>
        )}

        {tab === "setup" && (
          <section className="tab-panel" aria-labelledby="setup-title">
            <div className="panel-intro">
              <h2 id="setup-title">Job and resumes</h2>
              <p>
                Start with the job description, then add the resumes to screen. PDF, DOCX and TXT are read in full,
                including multi-column and letter-spaced layouts. Scanned image-only PDFs cannot be read.
              </p>
            </div>
            <div className="inputs">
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
            <div className="action-bar">
              <div className="action-hint">
                {!hasJd
                  ? "Add a job description to continue."
                  : jdAnalysis
                    ? "The job description has been read. Check the requirements next."
                    : "The AI drafts the must-haves first, so you can check them before any resume is scored."}
              </div>
              {jdAnalysis ? (
                <button type="button" className="btn primary" onClick={() => setTab("requirements")}>
                  Continue to requirements
                </button>
              ) : (
                <button type="button" className="btn primary" onClick={handleAnalyze} disabled={!llm || !hasJd || busy}>
                  {analyzing ? "Reading job description…" : "Read job description"}
                </button>
              )}
            </div>
          </section>
        )}

        {tab === "requirements" && (
          <section className="tab-panel" aria-labelledby="req-title">
            <div className="panel-intro">
              <h2 id="req-title">Requirements</h2>
              <p>
                {reviewing
                  ? "This is how the AI understood the job. Fix anything it got wrong before screening: every score follows these requirements."
                  : analyzing
                    ? "The AI is reading the job description…"
                    : "The requirements used for the current shortlist. To change them, edit and screen again."}
              </p>
            </div>
            {analyzing && <Loading text="Reading the job description and drafting the must-haves…" />}
            {jdAnalysis && <JdSummary analysis={jdAnalysis} editable={reviewing} onChange={setJdAnalysis} />}
            {jdAnalysis && (
              <div className="action-bar">
                <div className="action-hint">
                  {!reviewing ? (
                    "Editing clears the current shortlist."
                  ) : resumes.length ? (
                    `${resumes.length} resume${resumes.length === 1 ? "" : "s"} ready to screen against these requirements.`
                  ) : (
                    <>
                      No resumes yet.{" "}
                      <button type="button" className="link-btn" onClick={() => setTab("setup")}>
                        Add resumes
                      </button>
                    </>
                  )}
                </div>
                {reviewing ? (
                  <button
                    type="button"
                    className="btn accent"
                    onClick={handleScreen}
                    disabled={!llm || !resumes.length || busy}
                  >
                    Shortlist {resumes.length || ""} candidate{resumes.length === 1 ? "" : "s"}
                  </button>
                ) : (
                  <button type="button" className="btn secondary" onClick={editRequirements} disabled={running}>
                    Edit requirements
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {tab === "shortlist" && (
          <section className="tab-panel" aria-labelledby="shortlist-title">
            <div className="panel-intro panel-intro-row">
              <div>
                <h2 id="shortlist-title">Shortlist</h2>
                <p>
                  Ranked by category, then candidates at the role's level before overqualified ones, then by score.
                  Open a candidate to see the evidence for every must-have.
                </p>
              </div>
              <button type="button" className="btn secondary" onClick={editRequirements} disabled={running}>
                Edit requirements
              </button>
            </div>
            <Results
              results={results}
              running={running}
              progress={progress}
              timing={timing}
              retryCount={retryable.length}
              onRetry={handleRetry}
            />
          </section>
        )}
      </main>

      <footer className="footer">
        <span>AI Resume Screening · Sapphire Consulting Services</span>
        <span>The AI gives a first ranking. Read the top candidates' CVs before deciding.</span>
      </footer>
    </div>
  );
}

function Loading({ text }) {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden="true" />
      {text}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12">
      <path d="M2.5 6.2 L5 8.5 L9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function StatusPill({ health }) {
  if (!health) return <span className="pill">Connecting…</span>;
  if (health.status !== "ok") return <span className="pill pill-bad">Backend offline</span>;
  return <span className="pill pill-warn">AI model not configured</span>;
}
