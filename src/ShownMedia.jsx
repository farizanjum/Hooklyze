import React from "react";
import { ArrowUpRight } from "lucide-react";
import "./shown-media.css";

export function ShownWordmark({ decorative = false, light = false }) {
  return <img className={"shown-wordmark" + (light ? " shown-wordmark-light" : "")}
    src="/art/shown-media-wordmark.svg" width="117" height="16" alt={decorative ? "" : "Shown Media"} />;
}

export function ShownBookingLink({ onBook, compact = false }) {
  return <button type="button" onClick={onBook} className={"shown-link" + (compact ? " shown-link-compact" : "")}
    aria-label="Book a call with Shown Media" aria-haspopup="dialog">
    {compact && <ShownWordmark decorative />}
    <span>Book a call</span><ArrowUpRight size={14} aria-hidden="true" />
  </button>;
}

export function ShownInvite({ onBook, variant, elementRef }) {
  if (variant === "archive") return <aside className="film-invite">
    <div>
      <h2>Launching your startup?</h2>
      <p>Got the first line? Talk to Shown about the rest of the film.</p>
      <button type="button" onClick={onBook} aria-haspopup="dialog">Talk to Shown <ArrowUpRight size={15} aria-hidden="true" /></button>
    </div>
  </aside>;
  const title = variant === "review" ? "Want to turn this hook into a film?" : "Planning a launch film of your own?";
  return <aside ref={elementRef} className={"shown-invite shown-invite-" + variant} aria-label="Launch films with Shown Media">
    <ShownWordmark />
    <div className="shown-invite-copy"><h2>{title}</h2></div>
    <ShownBookingLink onBook={onBook} />
  </aside>;
}
