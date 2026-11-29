import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowUpRight,
  Link2,
  Pencil,
  X,
} from "lucide-react";
import { useFilmLibrary } from "./useFilmLibrary";
import { retrieve, reviewQuery } from "./retrieval.mjs";
import { Examples, Method, Research } from "./Examples";
import { HookReview } from "./HookReview";
import { ProductIdentity } from "./ProductIdentity";
import { WebsiteMark } from "./WebsiteMark";
import { hookIssue, parseWebsite, websiteHint } from "../server/input-validation.mjs";
import { ShownInvite, ShownWordmark } from "./ShownMedia";
import "./style.css";
import "./analyzer.css";
import { FilmBackdrop } from "./FilmBackdrop";
import "./reel.css";
import { Masthead, EndCredits } from "./SiteChrome";

const booking =
  "https://app.iclosed.io/e/shown/shown-media-viral-launch-call-45";
function Booking({ dialog, website }) {
  const [handedOff, setHandedOff] = useState(false);
  return (
    <dialog
      ref={dialog}
      className="booking shown-booking"
      onClose={() => setHandedOff(false)}
      aria-labelledby="booking-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current.close();
      }}
    >
      <div className="booking-card">
        <div className="booking-art">
          <ShownWordmark light />
          <button
            aria-label="Close booking"
            type="button"
            onClick={() => dialog.current.close()}
          >
            <X size={18} />
          </button>
        </div>
        <div className="booking-body">
          <h2 id="booking-title">Launching your startup?</h2>
          <p>Bring the hook you’re working on, or just the idea. Pick a time with Shown Media.</p>
          <form
            method="get"
            action={booking}
            target="_blank"
            rel="noopener noreferrer"
            onSubmit={() => setHandedOff(true)}
          >
            <label>
              Your name
              <input
                autoComplete="name"
                name="iclosedName"
                required
                maxLength={100}
                placeholder="First and last name"
              />
            </label>
            <label>
              Work email
              <input
                type="email"
                autoComplete="email"
                name="iclosedEmail"
                required
                maxLength={254}
                placeholder="you@company.com"
              />
            </label>
            <label>
              Company website <span>(optional)</span>
              <input
                key={website}
                autoComplete="url"
                inputMode="url"
                name="what-is-your-domain-name"
                defaultValue={website || ""}
                placeholder="yourcompany.com"
                maxLength={2048}
              />
            </label>
            <small>
              Continue to share these details with Shown’s scheduler and pick a
              time.
            </small>
            <button className="primary" type="submit">
              Continue to the calendar <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </form>
          {handedOff && (
            <p role="status" className="booking-fallback">
              Calendar didn’t load?{" "}
              <a
                href="https://www.linkedin.com/company/shown-media-ads"
                target="_blank"
                rel="noreferrer"
              >
                Find Shown on LinkedIn ↗
              </a>
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}
async function postJson(path, body, signal) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(
      data.error || "That request didn’t finish. Give it another try.",
    );
  return data;
}
function App() {
  const [hash, setHash] = useState(location.hash);
  const filmId = hash.startsWith("#film/") ? hash.slice(6) : "";
  const detail = Boolean(filmId);
  const {
    films: hooks,
    selected: selectedFilm,
    issue: libraryError,
    retry: retryLibrary,
  } = useFilmLibrary(filmId);
  const index = detail ? hooks.findIndex((item) => item.id === filmId) : -1;
  const [manual, setManual] = useState(false),
    [url, setUrl] = useState(""),
    [brief, setBrief] = useState(""),
    [product, setProduct] = useState(null);
  const [step, setStep] = useState("hook");
  const [pastedSite, setPastedSite] = useState(false);
  const [siteBlurred, setSiteBlurred] = useState(false);
  const [line, setLine] = useState(""),
    [activity, setActivity] = useState(""),
    [error, setError] = useState("");
  const [candidates, setCandidates] = useState([]),
    [report, setReport] = useState(null);
  const [status, setStatus] = useState(null);
  const request = useRef(null),
    focusNext = useRef(""),
    lineInput = useRef(null),
    siteInput = useRef(null),
    manualInput = useRef(null),
    resultView = useRef(null),
    dialog = useRef(null);
  useEffect(() => {
    const sync = () => setHash(location.hash);
    window.addEventListener("hashchange", sync);
    const controller = new AbortController();
    let timer;
    async function getStatus() {
      let next;
      try {
        const r = await fetch("/api/status", { signal: controller.signal });
        next = r.ok ? await r.json() : { connected: false };
      } catch {
        next = { connected: false };
      }
      if (!controller.signal.aborted) {
        setStatus(next);
        if (!next.connected) timer = setTimeout(getStatus, 5000);
      }
    }
    getStatus();
    return () => {
      window.removeEventListener("hashchange", sync);
      controller.abort();
      request.current?.abort();
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (detail) {
      window.scrollTo(0, 0);
      document.title =
        (selectedFilm?.company || "Film") + " opening · Hooklyze";
      return;
    }
    document.title = "Hooklyze — Analyze your hook";
    if (hash === "#method" || hash === "#rubric") {
      const method = document.getElementById("method");
      if (method) {
        method.open = true;
        method.scrollIntoView();
      }
    } else if (hash === "#examples" || hash === "#library")
      document.getElementById("examples")?.scrollIntoView();
    else if (hash === "#home" || hash === "#analyzer") window.scrollTo(0, 0);
  }, [hash, detail, hooks.length, selectedFilm?.company]);
  useEffect(() => {
    if (detail) return;
    const next = focusNext.current;
    focusNext.current = "";
    if (next === "line") lineInput.current?.focus();
    if (next === "site") {
      if (manual) manualInput.current?.focus();
      else if (product) {
        const details = document.querySelector(".product-details");
        if (details) details.open = true;
        document.getElementById("product-desc")?.focus();
      } else siteInput.current?.focus();
    }
    if (next === "report") {
      resultView.current?.focus({ preventScroll: true });
      resultView.current?.scrollIntoView({ block: "start" });
    }
  }, [step, product, report, manual, detail]);
  const choose = (n) => {
    location.hash = "film/" + hooks[n].id;
  };
  function start(kind) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setActivity(kind);
    setError("");
    return controller;
  }
  function finish(controller) {
    if (request.current === controller) {
      request.current = null;
      setActivity("");
    }
  }
  function cancel() {
    request.current?.abort();
    request.current = null;
    setActivity("");
  }
  function editHook() {
    cancel();
    setError("");
    setReport(null);
    focusNext.current = "line";
    setStep("hook");
  }
  function editFromHome() {
    if (report) editHook();
  }
  function editProduct() {
    cancel();
    setError("");
    setReport(null);
    focusNext.current = "site";
    setStep("product");
  }
  function toProduct(e) {
    e.preventDefault();
    const issue = hookIssue(line);
    if (issue) {
      setError(issue);
      lineInput.current?.focus();
      return;
    }
    setError("");
    focusNext.current = "site";
    setStep("product");
  }
  function useManual(next) {
    cancel();
    setError("");
    setReport(null);
    setProduct(null);
    focusNext.current = "site";
    setManual(next);
  }
  async function analyze(e, visualContext = "") {
    e?.preventDefault();
    if (activity) return;
    const text = line.trim();
    const issue = hookIssue(line);
    if (issue) {
      editHook();
      setError(issue);
      return;
    }
    if (!manual && !url.trim()) {
      setError("Enter your website, or choose “I don’t have a website” below.");
      siteInput.current?.focus();
      return;
    }
    if (!manual && !parseWebsite(url)) {
      setSiteBlurred(true);
      siteInput.current?.focus();
      return;
    }
    if (manual && brief.trim().length < 3) {
      setError("Tell us who your product helps and what it does.");
      manualInput.current?.focus();
      return;
    }
    const needsSite = !manual && !product;
    const controller = start(needsSite ? "site" : "review");
    setReport(null);
    try {
      let context = { description: brief.trim() };
      if (!manual) {
        const site =
          product ||
          (await postJson("/api/site", { url: url.trim(), hook: text }, controller.signal));
        if (controller.signal.aborted) return;
        context = {
          ...site,
          description: product ? brief.trim() : site.description,
        };
        if (!context.description)
          throw Error("Add a product description before reviewing your hook.");
        if (!product) {
          setProduct(site);
          setBrief(site.description);
        }
      }
      setCandidates(retrieve(reviewQuery(text, context), hooks));
      setActivity("review");
      const data = await postJson(
        "/api/review",
        { hook: line, product: { description: context.description, url: context.url }, visualContext },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      focusNext.current = "report";
      setReport({ ...data, context, visualContext });
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      finish(controller);
    }
  }
  function keyboardSubmit(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  }
  const referralShown = useRef(false);
  function openBook() {
    if (!dialog.current || dialog.current.open) return;
    if (report) {
      referralShown.current = true;
      try { sessionStorage.setItem("hooklyze.review-invite", "shown"); } catch {}
    }
    dialog.current.showModal();
  }
  function inviteAfterReview() {
    if (["deferred","ask","flag"].includes(report?.reviewStatus)) return;
    if (referralShown.current || dialog.current?.open) return;
    try {
      if (sessionStorage.getItem("hooklyze.review-invite") === "shown") return;
    } catch {}
    openBook();
  }
  return (
    <>
      <Masthead detail={detail} onHome={editFromHome} onBook={openBook} />
      <main className={detail ? undefined : "reel-page"}>
        {!detail && <FilmBackdrop />}
        {!detail && (
          <>
            {!report && <section className="intro" id="analyzer">
              <h1>
                Analyze your{" "}
                <span>
                  hook
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 150 13"
                    preserveAspectRatio="none"
                  >
                    <path
                      d="M4 9 Q64 0 146 6"
                      stroke="#f79438"
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </svg>
                </span>
                .
              </h1>
              <p>
                {step === "hook"
                  ? "Paste the first thing we hear in your launch film. Let’s make it land."
                  : "Now tell us what you’re launching. We’ll use it to sharpen your line."}
              </p>
              {step === "hook" ? (
                <form
                  className="composer context-form"
                  onSubmit={toProduct}
                  onKeyDown={keyboardSubmit}
                >
                  <label htmlFor="hook">Your opening hook</label>
                  <textarea
                    id="hook"
                    ref={lineInput}
                    value={line}
                    maxLength={500}
                    aria-describedby={error ? "hook-hint form-error" : "hook-hint"}
                    aria-invalid={!!error}
                    placeholder="What’s your first line?"
                    onChange={(e) => {
                      setLine(e.target.value);
                      setError("");
                    }}
                  />
                  <div className="composer-row">
                    <small id="hook-hint">2 words minimum · {line.length}/500</small>
                    <button className="primary" type="submit">
                      Continue <ArrowRight size={15} />
                    </button>
                  </div>
                </form>
              ) : (
                <form
                  className="composer context-form"
                  onSubmit={analyze}
                  onKeyDown={keyboardSubmit}
                >
                  <div className="draft-recap">
                    <div>
                      <small>Your hook</small>
                      <p>{line.trim()}</p>
                    </div>
                    <button
                      type="button"
                      onClick={editHook}
                      aria-label="Edit your hook"
                    >
                      <Pencil size={14} />
                    </button>
                  </div>
                  {manual ? (
                    <>
                      <label htmlFor="brief">What does your product do?</label>
                      <textarea
                        id="brief"
                        ref={manualInput}
                        value={brief}
                        onChange={(e) => {
                          setBrief(e.target.value);
                          setError("");
                        }}
                        readOnly={!!activity}
                        maxLength={1500}
                        placeholder="Who’s it for, and what can they do with it?"
                      />
                    </>
                  ) : product ? (
                    <>
                      <div className="product-bar">
                        <ProductIdentity product={product} compact />
                        <button
                          type="button"
                          disabled={!!activity}
                          onClick={() => {
                            setProduct(null);
                            setReport(null);
                            setError("");
                            focusNext.current = "site";
                          }}
                        >
                          Change website
                        </button>
                      </div>
                      <p className="brief-preview">{brief}</p>
                      <details className="product-details">
                        <summary>Product details</summary>
                        <label htmlFor="product-desc">
                          Edit the description
                        </label>
                        <textarea
                          id="product-desc"
                          value={brief}
                          onChange={(e) => setBrief(e.target.value)}
                          maxLength={1500}
                          readOnly={!!activity}
                        />
                        {product.evidence?.length > 0 && (
                          <ul>
                            {product.evidence.map((fact, i) => (
                              <li key={i}>{fact}</li>
                            ))}
                          </ul>
                        )}
                        <a href={product.url} target="_blank" rel="noreferrer">
                          Read source <ArrowUpRight size={12} />
                        </a>
                      </details>
                    </>
                  ) : (
                    <>
                      <label htmlFor="site">What’s your website?</label>
                      <div className="url-field">
                        <WebsiteMark value={url} post={postJson} busy={Boolean(activity)} pasted={pastedSite} />
                        <input
                          id="site"
                          ref={siteInput}
                          autoComplete="url"
                          inputMode="url"
                          spellCheck={false}
                          maxLength={2048}
                          value={url}
                          aria-invalid={siteBlurred && !!url.trim() && !parseWebsite(url)}
                          aria-describedby={siteBlurred && url.trim() && !parseWebsite(url) ? "website-hint" : undefined}
                          onBlur={() => setSiteBlurred(true)}
                          onChange={(e) => {
                            setSiteBlurred(false);
                            setPastedSite(e.nativeEvent.inputType === "insertFromPaste" || e.target.value.length - url.length > 1);
                            setUrl(e.target.value);
                            setError("");
                          }}
                          readOnly={!!activity}
                          placeholder="yourcompany.com"
                        />
                      </div>
                      {siteBlurred && url.trim() && !parseWebsite(url) && <p className="error" id="website-hint" role="alert">{websiteHint}</p>}
                    </>
                  )}
                  <div className="composer-row">
                    <button
                      className="sample"
                      type="button"
                      disabled={!!activity}
                      onClick={() => useManual(!manual)}
                    >
                      {manual ? <Link2 size={14} /> : <Pencil size={14} />}{" "}
                      {manual ? "Use my website" : "I don’t have a website"}
                    </button>
                    {activity ? (
                      <button
                        type="button"
                        className="primary"
                        onClick={cancel}
                      >
                        Cancel <X size={14} />
                      </button>
                    ) : (
                      <button
                        className="primary"
                        type="submit"
                        disabled={status?.connected === false}
                      >
                        Analyze my hook <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                  {activity === "site" && (
                    <div className="reading" role="status">
                      <i /> Reading your website…
                    </div>
                  )}
                </form>
              )}
              <small className="provider">
                {step === "product"
                  ? status?.connected
                    ? "No sign-up"
                    : status
                      ? "Reviewer offline · Reconnecting…"
                      : "Connecting to reviewer…"
                  : "Free to use · No sign-up"}
              </small>
              {error && (
                <p className="error" id="form-error" role="alert">
                  {error}
                </p>
              )}
            </section>}
            {activity === "review" && (
              <Research examples={candidates} onCancel={cancel} />
            )}
            {report && (
              <HookReview
                report={report}
                films={hooks}
                resultRef={resultView}
                onEdit={editHook}
                onEditProduct={editProduct}
                onBook={openBook}
                onFinishReading={inviteAfterReview}
                onReviewAgain={shot => analyze(null, shot)}
              />
            )}
          </>
        )}
        {libraryError ? (
          <section className="library-state" role="alert">
            <p>{libraryError}</p>
            <button type="button" onClick={retryLibrary}>
              Retry
            </button>
            {detail && <a href="#examples">All films</a>}
          </section>
        ) : hooks.length > 0 && (!detail || (selectedFilm && index >= 0)) ? (
          <Examples
            hooks={hooks}
            index={Math.max(0, index)}
            choose={choose}
            detail={detail}
            film={selectedFilm}
            onBook={openBook}
          />
        ) : (
          <section className="library-state" role="status">
            {detail ? "Loading the film…" : "Loading launch films…"}
          </section>
        )}
        {!detail && (
          <div className="booking-endstage">
            <ShownInvite variant="archive" onBook={openBook} />
          </div>
        )}
      </main>
      <EndCredits films={hooks} onHome={editFromHome} onBook={openBook}><Method /></EndCredits>
      <Booking dialog={dialog} website={product?.url} />
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
