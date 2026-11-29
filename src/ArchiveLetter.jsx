import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import "./archive-letter.css";

const envelope = "/art/shown-envelope.png";
const heart = "M375 236 C331 204 339 183 379 159 C417 138 474 106 455 76 C438 50 404 59 390 87 C375 54 342 50 326 72 C303 105 346 144 379 159";
const curve = heart + " C343 176 307 156 277 159 C218 164 218 224 254 253 S331 282 359 309";

function FilmLetter() {
  const id = useId().replace(/:/g, "");
  const path = useRef(null);
  const [frames, setFrames] = useState([]);
  useLayoutEffect(() => {
    const line = path.current;
    const length = line.getTotalLength();
    const cells = [];
    for (let s = 9; s < length - 8; s += 19) {
      const point = line.getPointAtLength(s);
      const next = line.getPointAtLength(s + 1);
      cells.push({ x: point.x, y: point.y, angle: Math.atan2(next.y - point.y, next.x - point.x) * 180 / Math.PI });
    }
    setFrames(cells);
  }, []);

  const paper = <use href={"#" + id + "-paper"} />;
  return <svg className="archive-letter-scene" viewBox="218 40 298 278" aria-hidden="true" focusable="false">
    <defs>
      <image id={id + "-paper"} href={envelope} width="1659" height="948" />
      <image id={id + "-stills"} href="/art/shown-reel.webp" width="384" height="40" />
      <clipPath id={id + "-body"}><rect x="0" y="435" width="1659" height="513" /></clipPath>
      <clipPath id={id + "-lid"}><rect width="1659" height="436" /></clipPath>
      <clipPath id={id + "-pocket"}><path d="M225 435 L829 648 L1428 435 V947 H225Z" /></clipPath>
      <linearGradient id={id + "-amber"} x1="0" y1="0" x2="1" y2=".12" gradientUnits="objectBoundingBox">
        <stop stopColor="#783414"/><stop offset=".34" stopColor="#f87920"/><stop offset=".62" stopColor="#a94d19"/>
        <stop offset=".8" stopColor="#ffab64"/><stop offset="1" stopColor="#bd571c"/>
      </linearGradient>
      <mask id={id + "-unroll"} maskUnits="userSpaceOnUse" x="-20" y="0" width="560" height="336">
        <path className="archive-reel-reveal" d={curve} fill="none" stroke="white" strokeWidth="26" pathLength="1" />
      </mask>
    </defs>
    <g transform="translate(222 111) rotate(5 145 90) scale(.178)">
      <g clipPath={"url(#" + id + "-body)"}>{paper}</g>
      <g transform="translate(0 435)"><g className="archive-letter-flap"><g transform="translate(0 -435)" clipPath={"url(#" + id + "-lid)"}>{paper}</g></g></g>
    </g>
    <g mask={"url(#" + id + "-unroll)"}>
      <path ref={path} d={curve} fill="none" stroke={"url(#" + id + "-amber)"} strokeWidth="16" />
      {frames.map(({x,y,angle}, i) => <g key={i} transform={`translate(${x} ${y}) rotate(${angle})`}>
        <svg x="-8.3" y="-4.8" width="16.6" height="9.6" viewBox={`${i % 6 * 64} 0 64 40`} preserveAspectRatio="none" opacity=".8">
          <use href={"#" + id + "-stills"}/>
        </svg>
        <path d="M-7 -6h3m5 0h3M-7 6h3m5 0h3" stroke="#24201b" strokeWidth="1.65" />
      </g>)}
    </g>
    <g className="archive-letter-pocket" transform="translate(222 111) rotate(5 145 90) scale(.178)" clipPath={"url(#" + id + "-pocket)"}>{paper}</g>
  </svg>;
}

const headline = "You might be our type.";
function writtenLine(line) {
  let position = 0;
  return line.split(/( )/).map((word, i) => word === " " ? " " :
    <span className="archive-letter-word" key={i}>{Array.from(word, letter =>
      <span className="archive-letter-char" key={position} style={{ "--letter": position++ }}>{letter}</span>
    )}</span>);
}

export function ArchiveLetter({ onBook }) {
  const card = useRef(null);
  const [phase, setPhase] = useState("waiting");
  useEffect(() => {
    let active = true;
    let visible = false;
    let loaded = false;
    const start = () => { if (visible && loaded && active) setPhase("playing"); };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { visible = true; observer.disconnect(); start(); }
    });
    observer.observe(card.current);
    const image = new Image();
    image.src = envelope;
    const fallback = () => { if (active) { active = false; setPhase("finished"); } };
    image.decode().then(() => { loaded = true; start(); }, fallback);
    const timer = setTimeout(() => { if (!loaded) fallback(); }, 1800);
    return () => { active = false; observer.disconnect(); clearTimeout(timer); };
  }, []);
  return <aside ref={card} className="hx-empty" data-letter={phase} aria-labelledby="archive-note-title">
    <FilmLetter />
    <h3 id="archive-note-title" aria-label={headline}><span aria-hidden="true">{writtenLine(headline)}</span></h3>
    <button className="archive-letter-invite" type="button" aria-haspopup="dialog" onClick={onBook}>
      Make a launch film with Shown <ArrowUpRight size={15} aria-hidden="true" />
    </button>
  </aside>;
}
