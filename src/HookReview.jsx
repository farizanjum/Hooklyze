import { CompanyMark } from "./CompanyMark";
import { ShownInvite } from "./ShownMedia";
import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Copy, Pencil, Play, Quote } from "lucide-react";
import { Scorecard } from "./Examples";
import { ProductIdentity } from "./ProductIdentity";
import { feedbackReasons } from "./feedback-reasons.mjs";
import "./review.css";

function ReviewVote({ token, kept }) {
  const [state, setState] = useState("ready");
  const [shareExample, setShareExample] = useState(false);
  const [reason, setReason] = useState("");
  const [receipt, setReceipt] = useState("");
  const locked = ["sending", "saved", "expired"].includes(state);
  async function vote(choice) {
    if (locked) return;
    setState("sending");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, choice, consent: true, shareExample, reason: reason || undefined }),
      });
      if (response.ok) {
        const result = await response.json();
        const receipts = { added: "Your line joined the reference library.", duplicate: "That line is already in the library.", ineligible: "This line wasn’t added as a reference." };
        setReceipt(receipts[result.exampleStatus] || "");
        setState("saved");
      } else if (response.status === 409) {
        setReceipt("This review already has a vote.");
        setState("saved");
      } else setState(response.status === 410 ? "expired" : "error");
    } catch { setState("error"); }
  }
  return <section className="review-vote" aria-labelledby="vote-title">
    <div><h2 id="vote-title">{kept ? "Would you keep this line?" : "Which line would you ship?"}</h2>
      <p>When a review uses archive examples, your vote helps choose examples for future reviews.</p></div>
    <label className="vote-reason">
      <span>What swayed you? <small>Optional</small></span>
      <select value={reason} disabled={locked} onChange={event => setReason(event.target.value)}>
        <option value="">Skip the reason</option>
        {Object.entries(feedbackReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <label className="share-example"><input type="checkbox" checked={shareExample} disabled={locked} onChange={e => setShareExample(e.target.checked)} />
      <span>Share my chosen line with other writers. You can vote without sharing it.</span></label>
    <div className="vote-options">
      {(kept ? [["good", "I’d keep it"], ["needs_work", "Needs work"]] : [["original", "My original"], ["suggested", "The edit"]]).map(([choice, label]) =>
        <button key={choice} type="button" disabled={locked} onClick={() => vote(choice)}>{label}</button>)}
    </div>
    <p role="status">{({ sending: "Saving…", saved: "Vote saved. " + receipt, expired: "This feedback form has expired.", error: "Couldn’t save your vote. Try again." })[state]}</p>
  </section>;
}

export function HookReview({ report, films, resultRef, onEdit, onEditProduct, onBook, onFinishReading, onReviewAgain }) {
  const [copyState, setCopyState] = useState("");
  const [firstShot, setFirstShot] = useState(report.visualContext || "");
  const endOfReview = useRef(null);
  const finishReading = useRef(onFinishReading);
  useEffect(() => { finishReading.current = onFinishReading; }, [onFinishReading]);
  useEffect(() => {
    const end = endOfReview.current;
    if (!end || !window.IntersectionObserver) return;
    let timer;
    let visible = false;
    let engaged = false;
    function schedule() {
      clearTimeout(timer);
      if (!visible || document.hidden) return;
      timer = setTimeout(() => {
        if (document.hidden || window.getSelection()?.toString() || document.querySelector("dialog[open]")) return;
        finishReading.current();
      }, engaged ? 1800 : 16000);
    }
    function interact() {
      if (engaged) return;
      engaged = true;
      schedule();
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }, { threshold: 0.85 });
    observer.observe(end);
    const events = ["wheel", "touchmove", "keydown", "pointerdown"];
    events.forEach(type => window.addEventListener(type, interact, { passive: true }));
    document.addEventListener("visibilitychange", schedule);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      events.forEach(type => window.removeEventListener(type, interact));
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [report]);
  const { context, revision, reviewedHook, scores, reasons, observation, advice } = report;
  const kept = !report.generation && (report.editKind === "keep" || revision.trim() === reviewedHook.trim());
  const needsCheck = report.reviewStatus === "flag" || (kept && Boolean(report.contextConflict));
  const asking = report.reviewStatus === "ask";
  const deferred = report.reviewStatus === "deferred";
  const verdictHeading = deferred ? "Review incomplete" : needsCheck ? "Check this claim" : asking ? "What’s in the first shot?" : kept ? "Keep this opener" : report.generation ? "Your opening line" : "Try this opener";
  const matches = (report.matchedIds || []).map(id => films.find(f => f.id === id)).filter(Boolean);

  async function copyLine() {
    try {
      await navigator.clipboard.writeText(revision);
      setCopyState("Copied");
    } catch {
      setCopyState("Select the line to copy it.");
    }
  }

  return (
    <section id="analyzer" className="hook-review" ref={resultRef} tabIndex="-1" aria-labelledby="review-title">
      <header className="review-heading">
        <h1 id="review-title">Your hook review<span>.</span></h1>
        <div className="review-actions">
          <button type="button" className="identity-action" onClick={onEditProduct} aria-label="Edit product context">
            <ProductIdentity product={context} compact /><Pencil size={13} />
          </button>
          <button type="button" className="draft-action" onClick={onEdit}>Edit draft <Pencil size={14} /></button>
        </div>
      </header>
      <div className="review-spread">
        <article className="review-script">
          <CompanyMark product={context} className="review-watermark" />
          <div className="script-head"><Quote size={20} aria-hidden="true" /><h2>{verdictHeading}</h2></div>
          <blockquote>{revision}</blockquote>
          <button type="button" className="script-copy" onClick={copyLine}>
            {copyState === "Copied" ? <Check size={14} /> : <Copy size={14} />} <span aria-live="polite">{copyState || "Copy hook"}</span>
          </button>
          {!report.generation && !kept && <div className="submitted-line"><h3>Your original</h3><p>“{reviewedHook}”</p></div>}
        </article>
        <article className="editor-notes">
          <h2>Editor’s notes</h2>
          <div><h3>{deferred ? "What happened" : asking ? "What’s missing" : needsCheck ? "What to check" : kept ? "Why keep it" : report.generation ? "Why this opening" : "Why change it"}</h3><p>{report.decisionReason}</p></div>
          {report.contextConflict && <div><h3>Check these two claims</h3><p>Your line says “{report.contextConflict.quote}”. Your brief says “{report.contextConflict.fact}”.</p></div>}
          {needsCheck && <button className="draft-action" onClick={onEditProduct}>{report.question || "Check the product details"} <Pencil size={13} /></button>}
          {asking && <form className="shot-followup" onSubmit={e => { e.preventDefault(); if (firstShot.trim()) onReviewAgain(firstShot.trim()); }}>
            <label htmlFor="first-shot">{report.question || "What does the viewer see?"}</label>
            <textarea id="first-shot" value={firstShot} maxLength={500} required onChange={e => setFirstShot(e.target.value)} />
            <button className="draft-action" type="submit" disabled={!firstShot.trim()}>Review with this shot <ArrowRight size={13} /></button>
          </form>}
          {deferred && <button className="draft-action" onClick={() => onReviewAgain(report.visualContext || "")}>Try the review again <ArrowRight size={13} /></button>}
          {observation && observation !== report.decisionReason && <div><h3>How it lands</h3><p>{observation}</p></div>}
          {advice && advice !== report.question && advice !== report.decisionReason && advice !== observation && <div><h3>{report.generation || kept ? "Next beat" : "Editing note"}</h3><p>{advice}</p></div>}
          {context?.description && <div className="editor-context">
            <h3>{context.url ? <a href={context.url} target="_blank" rel="noreferrer">Product context <ArrowUpRight size={12} /></a> : "Your product brief"}</h3>
            <p>{context.description}</p>
          </div>}
        </article>
      </div>
      {scores?.length === 6 && <div className="review-score">
        <Scorecard label={report.generation ? "Opening scorecard" : "Your original’s scorecard"} scores={scores} reasons={reasons} all />
      </div>}
      {matches.length > 0 && <section className="review-examples" aria-labelledby="review-examples-title">
        <h2 id="review-examples-title">Compare the openings</h2>
        <div className="review-matches">{matches.map(film => <a href={"#film/" + film.id} key={film.id}>
          <span className="match-thumb"><img alt="" src={film.poster} loading="lazy" /><Play size={16} fill="currentColor" /></span>
          <span className="match-description"><strong className="company-line"><CompanyMark film={film} /><span>{film.company}</span></strong><span>“{film.line}”</span></span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>)}</div>
      </section>}
      <details className="review-method">
        <summary>How this review works <ChevronDown size={15} /></summary>
        <p>{report.mode} scores the opening on six editorial questions. A second model checks proposed changes. An edit has to beat the original in both reading orders. Your brief supplies the product facts. Archive films and voluntarily shared lines supply examples of writing techniques.</p>
        {report.defense && <p><strong>Independent read · {report.defense.model}</strong><br />{report.defense.why}</p>}
        {report.comparison && <p><strong>Blind comparison · {report.comparison.orders} reading orders</strong><br />{report.comparison.why}</p>}
        {report.communityExampleUsed && <p>This review used a contributor’s opening as a technique example.</p>}
        {report.sourceFacts?.length > 0 && <div className="context-source"><h3>Details used for the edit</h3><ul>{report.sourceFacts.map(fact => <li key={fact}>{fact}</li>)}</ul></div>}
      </details>
      {report.feedbackToken && <ReviewVote key={report.feedbackToken} token={report.feedbackToken} kept={kept} />}
      <ShownInvite variant="review" onBook={onBook} elementRef={endOfReview} />
    </section>
  );
}
