import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Film, CornerDownRight, ArrowUpRight } from "lucide-react";
import { ShownBookingLink } from "./ShownMedia";
import "./site-chrome.css";

function Mark() {
  return (
    <svg viewBox="0 0 38 38" aria-hidden="true">
      <path
        fill="#f87920"
        d="M5 10.5C5 6.9 8 4 11.5 4h15C31 4 34 7 34 11.5v11c0 4.5-3 7.5-7.5 7.5H16l-8.5 5V29A7 7 0 0 1 4 22.8z"
      />
      <path
        d="M12 13v5.5a3 3 0 0 1-3 3M23 13v5.5a3 3 0 0 1-3 3"
        stroke="#24201b"
        strokeWidth="3.8"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}


const clampUnit = value => Math.max(0, Math.min(1, value));

// Uneven deposits peel from the outside in. The shoulders stay wide as each neck thins.
const deposits = [
  { x: 87, spread: 82, lean: 11, limit: .83 },
  { x: 263, spread: 108, lean: -19, limit: 1.05 },
  { x: 481, spread: 124, lean: 13, limit: 1.14 },
  { x: 692, spread: 105, lean: 20, limit: .99 },
  { x: 898, spread: 92, lean: -10, limit: .89 },
];

function adhesiveShape(phase) {
  // A continuous meniscus at each surface rounds off the roots of the bridges.
  let shape = "M0 0H1000V2Q800 4 700 2T370 3T0 2Z M0 40H1000V38Q820 34 690 38T370 37T0 38Z";
  for (const { x, spread, lean, limit } of deposits) {
    const pull = clampUnit(phase / limit);
    const center = x + lean * pull;
    const half = 1 + spread * .72 * (1 - pull ** 1.6);
    const left = x - spread;
    const right = x + spread;
    if (phase < limit) {
      shape += ` M${left} 0H${right} C${x+half} 4 ${center+half} 11 ${center+half} 20
        S${x+half} 36 ${right} 40 H${left} C${x-half} 36 ${center-half} 29 ${center-half} 20
        S${x-half} 4 ${left} 0Z`;
    } else {
      const tip = 19 * (1 - clampUnit((phase - limit) * 3)) + 1;
      shape += ` M${left} 0H${right} C${center+8} 2 ${center+3} ${tip} ${center} ${tip}
        S${center-7} 3 ${left} 0Z M${left} 40H${right} C${center+7} 38 ${center+3} ${40-tip} ${center} ${40-tip}
        S${center-8} 38 ${left} 40Z`;
    }
  }
  return shape;
}

export function Masthead({ onHome, onBook, detail }) {
  const header = useRef(null);
  useLayoutEffect(() => {
    const node = header.current;
    const main = node.nextElementSibling;
    const rail = node.querySelector(".mast-rail");
    const sheet = node.querySelector(".mast-adhesive");
    const film = sheet.querySelector("path");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let phase;
    let previousTime = 0;
    let velocity = 0;
    let lastPaint = "";

    function paint(time = performance.now()) {
      frame = 0;
      const boundary = main.querySelector(".hx-gallery, .library-state");
      const railHeight = rail.offsetHeight;
      const clearance = boundary ? boundary.getBoundingClientRect().top - railHeight : Infinity;
      // The section approaching the header controls both the peel and its reversal.
      const approach = detail ? 0 : clampUnit((200 - clearance) / 145);
      const release = detail ? 0 : clampUnit((55 - clearance) / 55);
      const held = detail ? 0 : clampUnit(window.scrollY / 110);
      const hidden = release === 1;
      const target = hidden ? 2 : held * (.26 + .74 * approach) + release;
      if (phase === undefined || hidden || motion.matches) {
        phase = target;
        velocity = 0;
      } else {
        // A damped spring gives the adhesive inertia on fast scroll reversals.
        let remaining = Math.max(0, Math.min(48, time - previousTime)) / 1000;
        while (remaining > 0) {
          const step = Math.min(remaining, 1 / 120);
          velocity += (155 * (target - phase) - 21 * velocity) * step;
          phase += velocity * step;
          remaining -= step;
        }
        if (Math.abs(target - phase) < .001 && Math.abs(velocity) < .015) {
          phase = target;
          velocity = 0;
        }
      }
      previousTime = time;
      if (phase !== target || velocity) frame = requestAnimationFrame(paint);
      const signature = [phase, hidden, motion.matches].join(",");
      if (signature === lastPaint) return;
      lastPaint = signature;

      const stretch = clampUnit(phase);
      const recovery = clampUnit(phase - 1);
      const snap = recovery * recovery * (3 - 2 * recovery);
      const gap = 40 * stretch * (1 - snap);
      node.inert = hidden;
      node.style.visibility = hidden ? "hidden" : "";
      rail.style.transform = motion.matches ? "" : `translateY(calc(${gap}px - ${snap*105}%))`;
      rail.style.borderStartStartRadius = rail.style.borderStartEndRadius = `${18 * stretch}px`;
      node.style.setProperty("--seam", String(1 - snap));
      film.setAttribute("d", adhesiveShape(Math.max(0, phase)));
      sheet.style.height = `${gap + 2}px`;
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(paint);
    }
    const layout = new ResizeObserver(schedule);
    layout.observe(main);
    layout.observe(rail);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    motion.addEventListener("change", schedule);
    paint();
    return () => {
      cancelAnimationFrame(frame);
      layout.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      motion.removeEventListener("change", schedule);
    };
  }, [detail]);
  return <header className={"masthead" + (detail ? "" : " mast-analyzer")} ref={header}>
    <div className="mast-surface">
      <div className="mast-bond" aria-hidden="true">
        <svg className="mast-adhesive" viewBox="0 0 1000 40" preserveAspectRatio="none"><path /></svg>
      </div>
    <div className="mast-rail">
      <a href="#home" className="mast-brand" onClick={onHome} aria-label="Hooklyze home">
        <span className="mast-stamp" aria-hidden="true"><Mark /><i /></span>Hooklyze
      </a>
      <nav aria-label="Primary" className="mast-links">
        <a href="#examples">Examples</a>
        <a href="#method" onClick={() => {
          const method = document.getElementById("method");
          if (method) method.open = true;
        }}>How it works</a>
      </nav>
      <ShownBookingLink compact onBook={onBook} />
    </div>
    </div>
  </header>;
}

const featuredIds = ["light-anchor", "browserbase", "elevenlabs-studio4", "wispr-flow-3"];

export function EndCredits({ films, onHome, onBook, children }) {
  const [position, setPosition] = useState(0);
  const features = featuredIds.map(id => films.find(film => film.id === id)).filter(Boolean);
  const active = features[position % (features.length || 1)];
  const projector = useRef(null);
  const [visible, setVisible] = useState(false);
  const [reading, setReading] = useState(false);
  const hasFilm = Boolean(active);

  useEffect(() => {
    if (!hasFilm) return;
    let inView = false;
    const syncVisibility = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.25;
      syncVisibility();
    }, { threshold: 0.25 });
    observer.observe(projector.current);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, [hasFilm]);

  useEffect(() => {
    if (!visible || reading || features.length < 2) return;
    const timer = window.setTimeout(() => setPosition(i => i + 1), 2500);
    return () => window.clearTimeout(timer);
  }, [visible, reading, position, features.length]);

  return <footer className="end-credits" id="credits">
    <div className="credit-tiles">
      <div className="credit-title" style={active ? { "--still": `url("${active.poster}")` } : undefined}>
        <a href="#examples" className="credit-index"><Film size={16} aria-hidden="true" />
          {films.length ? films.length.toLocaleString("en-US") + " launch films" : "Launch films"} <ArrowUpRight size={14} aria-hidden="true" />
        </a>
        <a href="#home" className="credit-word" aria-label="Hooklyze home" onClick={onHome}><span className="credit-ink">Hooklyze</span><Mark /></a>
      </div>
      {active && <div className="credit-projector" ref={projector}>
        <a className="credit-still" onFocus={event => setReading(event.currentTarget.matches(":focus-visible"))} onBlur={() => setReading(false)}
          href={"#film/" + active.id} aria-label={"Explore the " + active.company + " opening"}>
          <span key={active.id} className={"credit-gate" + (position ? " is-advancing" : "")} aria-hidden="true">
            <img src={active.poster} alt="" />
            <i className="credit-shutter" />
          </span>
          <span className="credit-cue"><CornerDownRight aria-hidden="true" /> In the archive</span>
          <span className="credit-caption">{active.company} <ArrowUpRight aria-hidden="true" /></span>
        </a>
      </div>}
    </div>
    {children}
    <div className="credit-baseline">
      <a href="#home" onClick={onHome}>Back to your hook <ArrowUp size={15} aria-hidden="true" /></a>
      <ShownBookingLink compact onBook={onBook} />
    </div>
  </footer>;
}
