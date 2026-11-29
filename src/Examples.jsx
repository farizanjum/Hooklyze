import { CompanyMark } from "./CompanyMark";
import { ArchiveLetter } from "./ArchiveLetter";
import { ShownInvite } from "./ShownMedia";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Check,
  PencilLine,
  ChevronDown,
  Eye,
  Film,
  Link,
  Pause,
  Play,
  ScanLine,
  Search,
  X,
} from "lucide-react";
import { clock, compact, date, rubric } from "./rubric";
import { FilterPicker, Paging } from "./GalleryControls";
import "./examples.css";

function External({ href, children, className = "" }) {
  if (!href) return null;
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={15} aria-hidden="true" />
    </a>
  );
}

function goToFilm(event, index, choose) {
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  )
    return;
  event.preventDefault();
  choose(index);
}

function radarPoint(index, total, value) {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / total;
  return [
    174 + Math.cos(angle) * value * 17,
    112 + Math.sin(angle) * value * 17,
  ];
}

function Radar({ axes, scores, mini = false }) {
  const ring = (scale) =>
    axes.map((_, i) => radarPoint(i, axes.length, scale).join(",")).join(" ");
  return (
    <svg
      className={mini ? "hx-mini-radar" : "hx-radar"}
      viewBox={mini ? "89 21 170 182" : "0 0 348 228"}
      aria-hidden="true"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <polygon
          key={n}
          points={ring(n)}
          fill="none"
          stroke={n === 5 ? "#777067" : "#454143"}
          strokeWidth={mini ? 2 : 1}
        />
      ))}
      {axes.map((name, i) => {
        const [x, y] = radarPoint(i, axes.length, 5);
        return (
          <line
            key={name}
            x1="174"
            y1="112"
            x2={x}
            y2={y}
            stroke="#565050"
            strokeDasharray="2 3"
          />
        );
      })}
      {scores && (
        <polygon
          points={scores
            .map((v, i) => radarPoint(i, axes.length, v).join(","))
            .join(" ")}
          fill="#ffa05044"
          stroke="#ffa75f"
          strokeWidth={mini ? 3.6 : 2.3}
          strokeLinejoin="round"
        />
      )}
      {axes.map((name, i) => {
        const [x, y] = radarPoint(i, axes.length, scores?.[i] || 0);
        const [lx, ly] = radarPoint(i, axes.length, 5.9);
        const anchor =
          Math.abs(lx - 174) < 2 ? "middle" : lx < 174 ? "end" : "start";
        return (
          <g key={name}>
            {scores && (
              <circle
                cx={x}
                cy={y}
                r={mini ? 3.9 : 3.2}
                fill="#ffb477"
                stroke="#30221b"
              />
            )}
            {!mini && (
              <text x={lx} y={ly + 4} textAnchor={anchor}>
                {name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const axisNames = [
  "Clarity",
  "Stakes",
  "Specificity",
  "Curiosity",
  "Pattern",
  "Payoff",
];
const pageSize = 12;
const sentences =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "sentence" })
    : null;
const galleryStateKey = "hooklyze.gallery.v1";
const emptyFilters = { query: "", pattern: "", industry: "", technique: "", page: 1 };
function readGalleryState() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(galleryStateKey));
    if (
      typeof saved?.query === "string" &&
      typeof saved.pattern === "string" &&
      Number.isInteger(saved.page) &&
      saved.page > 0
    )
      return {
        ...emptyFilters,
        query: saved.query,
        page: saved.page,
        pattern: saved.pattern,
        industry: typeof saved.industry === "string" ? saved.industry : "",
        technique: typeof saved.technique === "string" ? saved.technique : "",
      };
  } catch {
    // Storage can be unavailable in a private browsing context.
  }
  return emptyFilters;
}

function scoreValues(scores) {
  return Array.isArray(scores) &&
    scores.length === rubric.length &&
    scores.every((v) => Number.isFinite(v) && v >= 1 && v <= 5)
    ? scores
    : null;
}

function scoreType(film, available) {
  if (!available || film.gradingMethod === "unscored") return "Unscored";
  if (film.gradingMethod === "local-rubric") return "Text-cue estimate";
  if (film.gradingMethod === "editorial") return "Seed close reading";
  if (film.gradingMethod === "transcript-review") return "AI transcript review";
  return "Hook score";
}

function openingStatus(film) {
  if (film.openingStatus === "visual-first")
    return "The source transcript starts after the opening.";
  if (film.openingStatus === "no-transcript" || !film.line)
    return "No opening transcript is available.";
  return "";
}

export function Scorecard({
  scores,
  reasons = [],
  all = false,
  label = "Hook scorecard",
  note,
}) {
  const values = scoreValues(scores);
  return (
    <div className={"hx-score " + (all ? "hx-score-expanded" : "")}>
      <div className="hx-tile-title">
        <h3>{label}</h3>
        {values && <span>out of 5</span>}
      </div>
      {note && <p className="hx-score-source">{note}</p>}
      <Radar axes={axisNames} scores={values} />
      <dl className="hx-score-rows">
        {rubric.map(([name], i) => (
          <div key={name}>
            <dt>
              <strong>{name}</strong>
              <span>
                {values ? (
                  <>
                    {values[i]}
                    <small>/5</small>
                  </>
                ) : (
                  "—"
                )}
              </span>
            </dt>
            {values && reasons?.[i] && <dd>{reasons[i]}</dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}

function Poster({ film, eager = false }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="hx-card-frame">
      {film.poster && !failed ? (
        <img
          src={film.poster}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="hx-poster-fallback">
          <Film size={23} />
          <span>{film.company || film.launch}</span>
        </div>
      )}
      {film.video && film.poster && !failed && (
        <span className="hx-card-play" aria-hidden="true">
          <Play size={15} fill="currentColor" />
        </span>
      )}
      {Number.isFinite(film.duration) && film.duration > 0 && (
        <span className="hx-duration">
          <Film size={11} />
          {clock(Math.round(film.duration))}
        </span>
      )}
    </div>
  );
}

function CardAnalysis({ film }) {
  const values = scoreValues(film.scores);
  const fullLine = film.fix || film.read || film.take;
  const note =
    film.cardNote ||
    (values
      ? fullLine || film.reasons?.[values.indexOf(Math.max(...values))]
      : film.scoreNote || openingStatus(film)) ||
    "This opening is awaiting a scored review.";
  return (
    <div className="hx-card-analysis">
      <div className="hx-card-analysis-title">
        <span>{scoreType(film, values)}</span>
        {values && <small>/5</small>}
      </div>
      <div className="hx-mini-profile">
        <Radar axes={axisNames} scores={values} mini />
        <dl>
          {axisNames.map((name, i) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{values?.[i] ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="hx-card-note">
        <PencilLine size={13} aria-hidden="true" />
        <p>{sentences?.segment(note).containing(0)?.segment.trim() || note}</p>
      </div>
    </div>
  );
}

function FilmCard({ film, index, choose, eager, tag }) {
  const hasLine = Boolean(film.line && !openingStatus(film));
  return (
    <a
      className="hx-film-card"
      href={"#film/" + film.id}
      onClick={(e) => goToFilm(e, index, choose)}
      aria-label={
        "Open " + film.company + " — " + (film.launch || "launch film")
      }
    >
      <Poster film={film} eager={eager} />
      <div className="hx-card-content">
        <div className="hx-card-meta">
          <strong className="company-line"><CompanyMark film={film} /><span>{film.company}</span></strong>
          {tag && <span title={tag}>{tag}</span>}
        </div>
        {hasLine ? (
          <blockquote>“{film.line}”</blockquote>
        ) : (
          <div className="hx-card-no-line">{film.launch || film.company}</div>
        )}
        <CardAnalysis film={film} />
        <div className="hx-card-bottom">
          <span>
            {Number.isFinite(film.views) ? (
              <>
                <Eye size={13} />
                {compact(film.views)} views
              </>
            ) : (
              <>
                <Film size={13} />
                {film.platform || "Original film"}
              </>
            )}
          </span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </div>
      </div>
    </a>
  );
}

// Unify equivalent labels from the two directories while keeping distinct industries.
const sectorAliases = {
  "ai & machine learning":"AI & ML", "ai & ml":"AI & ML",
  "developer tools":"Developer tools", "productivity":"SaaS & productivity",
  "healthtech":"Health & bio", "ecommerce":"Commerce",
  "hardware & deep tech":"Hardware & devices", "climate":"Climate & energy",
  "housing / construction tech":"Property & construction", "property tech":"Property & construction",
};
function industryName(film) {
  const name = film.sector?.trim() || "Uncategorized";
  return sectorAliases[name.toLowerCase()] || name;
}

function Gallery({ hooks, choose, browse, setBrowse, onBook }) {
  const {query, pattern, industry, technique} = browse;
  const heading = useRef(null);
  const searchIndex = useMemo(() => hooks.map((film,index) => {
    const sector = industryName(film);
    const techniques = [...new Set(film.techniqueLabels || film.techniques?.map(t => t.label) || [])];
    const text = [film.company,film.launch,film.line,film.pattern,film.sector,sector,film.platform,...techniques].filter(Boolean).join(" ").toLocaleLowerCase();
    return {film,index,sector,text,techniques};
  }),[hooks]);
  const needle=query.trim().toLocaleLowerCase();
  const {filtered, facets} = useMemo(() => {
    const entries = needle ? searchIndex.filter(e => e.text.includes(needle)) : searchIndex;
    const values = {
      pattern: e => e.film.pattern ? [e.film.pattern] : [],
      industry: e => [e.sector],
      technique: e => e.techniques
    };
    const selected = { pattern, industry, technique };
    const matches = (e, ignore) => Object.keys(values).every(key =>
      key === ignore || !selected[key] || values[key](e).includes(selected[key]));
    const facets = Object.keys(values).map(kind => {
      const subset = entries.filter(e => matches(e,kind));
      const tally = new Map(selected[kind] ? [[selected[kind],0]] : []);
      for (const e of subset) for (const label of values[kind](e)) tally.set(label,(tally.get(label) || 0) + 1);
      const options = [...tally].sort(([a],[b]) => a.localeCompare(b));
      return {kind,options,value:selected[kind],total:subset.length};
    });
    return {filtered:entries.filter(e => matches(e)), facets};
  }, [searchIndex,needle,pattern,industry,technique]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(browse.page, pages);
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const active = Boolean(needle || pattern || industry || technique);
  const update = (changes) =>
    setBrowse((prev) => ({ ...prev, page: 1, ...changes }));
  function go(next, returnToTop) {
    update({ page: next });
    if (returnToTop)
      requestAnimationFrame(() => {
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: "start" });
      });
  }
  return (
    <section
      className="examples hx-gallery"
      id="examples"
      aria-label="Launch film examples"
    >
      <div className="hx-gallery-top">
        <div className="hx-gallery-title">
          <span className="live-dot" aria-hidden="true" />
          <h2 ref={heading} tabIndex="-1">
            Explore the openings
          </h2>
        </div>
        <span className="hx-archive-count"><b>{hooks.length.toLocaleString("en-US")}</b> films</span>
        <div className="hx-tools">
          <label className="hx-search">
            <Search size={16} aria-hidden="true" />
            <input
              aria-label="Search films"
              placeholder="Search films, lines or techniques"
              type="search"
              value={query}
              onChange={(e) => update({ query: e.target.value })}
            />
          </label>
          {facets.map(facet => <FilterPicker key={facet.kind} {...facet} onChange={next => update({[facet.kind]:next})}/>)}
        </div>
      </div>
      <div className="hx-gallery-status">
        <div className="hx-results-top">
          <span role="status">{active && <strong>{filtered.length.toLocaleString()} {filtered.length === 1 ? "match" : "matches"}{filtered.length > 0 && " · "}</strong>}{filtered.length > 0 && <>Showing {(start+1).toLocaleString()}–{(start+slice.length).toLocaleString()}</>}</span>
          {active && (
            <button onClick={() => update(emptyFilters)}>
              Clear filters <X size={12} />
            </button>
          )}
        </div>
        <Paging page={page} total={pages} go={(value) => go(value, false)} />
      </div>
      {slice.length ? (
        <>
          <div className="hx-grid">
            {slice.map(({ film, index }, i) => (
              <FilmCard
                key={film.id}
                film={film}
                tag={technique || pattern || film.techniqueLabels?.[0] || film.pattern}
                index={index}
                choose={choose}
                eager={i < 3}
              />
            ))}
          </div>
          <div className="hx-bottom-pages">
            <Paging page={page} total={pages} go={(value) => go(value, true)} />
          </div>
        </>
      ) : (
        <ArchiveLetter onBook={onBook} />
      )}
    </section>
  );
}

function FilmPlayer({ film }) {
  const ref = useRef(null);
  const stopAt = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState("full");
  const [position, setPosition] = useState(0);
  const [error, setError] = useState(false);
  const openingEnd = Number.isFinite(film.hookEnd) ? film.hookEnd : null;
  const opening = openingStatus(film)
    ? []
    : film.openingSegments?.length
      ? film.openingSegments.filter((s) => s.text && Number.isFinite(s.start))
      : [{ start: film.time || 0, end: openingEnd, text: film.line }];
  async function play(start, end) {
    const video = ref.current;
    if (!video) return;
    stopAt.current = end;
    setMode(end == null ? "full" : "opening");
    setError(false);
    try {
      video.currentTime = start;
      await video.play();
    } catch (err) {
      if (err.name !== "AbortError") setError(true);
    }
  }
  function onTime() {
    const video = ref.current;
    if (!video) return;
    setPosition(video.currentTime);
    if (stopAt.current !== null && video.currentTime >= stopAt.current) {
      const end = stopAt.current;
      stopAt.current = null;
      video.pause();
      if (video.currentTime > end + 0.03) video.currentTime = end;
    }
  }
  return (
    <div className="hx-player">
      <div className="hx-stage">
        {film.video ? (
          <video
            ref={ref}
            src={film.video}
            poster={film.poster}
            controls
            playsInline
            preload="none"
            aria-label={film.company + " " + film.launch + " launch film"}
            onTimeUpdate={onTime}
            onPlay={() => {
              setPlaying(true);
              if (stopAt.current === null) setMode("full");
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              stopAt.current = null;
            }}
            onError={() => setError(true)}
          />
        ) : (
          <div className="hx-source-stage">
            {film.poster && (
              <img
                src={film.poster}
                alt=""
                onError={(e) => (e.currentTarget.hidden = true)}
              />
            )}
            <External
              className="hx-outline"
              href={film.embedUrl || film.source || film.directory}
            >
              Watch at the source
            </External>
          </div>
        )}
      </div>
      {film.video && (
        <div className="hx-play-tools">
          <button
            className="hx-primary"
            onClick={() =>
              playing && mode === "full" ? ref.current?.pause() : play(0, null)
            }
          >
            {playing && mode === "full" ? (
              <Pause size={15} />
            ) : (
              <Play size={15} fill="currentColor" />
            )}
            {playing && mode === "full" ? "Pause film" : "Play full film"}
            {film.duration > 0 && (
              <small>{clock(Math.round(film.duration))}</small>
            )}
          </button>
          {openingEnd !== null && (
            <button
              className="hx-outline"
              onClick={() =>
                playing && mode === "opening"
                  ? ref.current?.pause()
                  : play(0, openingEnd)
              }
            >
              {playing && mode === "opening" ? (
                <Pause size={15} />
              ) : (
                <AudioLines size={16} />
              )}
              {playing && mode === "opening"
                ? "Pause opening"
                : "Play the opening"}
              <small>{clock(Math.round(openingEnd))}</small>
            </button>
          )}
        </div>
      )}
      {error && (
        <div role="status" className="hx-source-error">
          The source player isn’t loading.{" "}
          <External href={film.embedUrl || film.source || film.directory}>
            Watch on {film.platform || "the original post"}
          </External>
        </div>
      )}
      <div className="hx-transcript">
        <div className="hx-tile-title">
          <h3>Opening transcript</h3>
        </div>
        {film.transcriptSource && (
          <p className="hx-transcript-source">{film.transcriptSource}</p>
        )}
        {!opening.length && (
          <p className="hx-no-transcript">
            {openingStatus(film) || "No timestamped opening is available."}
          </p>
        )}
        <ol>
          {opening.map((s, i) => (
            <li key={s.start + "-" + i}>
              <button
                disabled={!film.video || error}
                className={
                  playing &&
                  position >= s.start &&
                  position < (s.end ?? film.duration)
                    ? "hx-current"
                    : ""
                }
                aria-label={"Play from " + clock(s.start) + ". " + s.text}
                onClick={() => play(s.start, openingEnd)}
              >
                <time>{clock(s.start)}</time>
                <span>{s.text}</span>
                {film.video && !error && <Play size={12} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
function PostStats({ hooks, film }) {
  const counts = hooks
    .filter((h) => film.platform && h.platform === film.platform)
    .map((h) => h.views)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const mid = Math.floor(counts.length / 2);
  const median =
    counts.length % 2 ? counts[mid] : (counts[mid - 1] + counts[mid]) / 2;
  const rank = counts.filter((v) => v > film.views).length + 1;
  const comparable = Number.isFinite(film.views) && counts.length > 1;
  const max = Math.max(1, median, film.views || 0);
  if (!Number.isFinite(film.views))
    return (
      <section className="hx-panel hx-stats">
        <div className="hx-tile-title">
          <h3>Post stats</h3>
          <Eye size={18} aria-hidden="true" />
        </div>
        <p className="hx-missing-stats">
          We don’t have a public view count for this {film.platform} post.
        </p>
        <External href={film.source} className="hx-source-link">
          Open the original post
        </External>
      </section>
    );
  return (
    <section className="hx-panel hx-stats">
      <div className="hx-tile-title">
        <h3>How the post did</h3>
        <Eye size={18} aria-hidden="true" />
      </div>
      <div className="hx-big-count">
        {Number.isFinite(film.views) ? compact(film.views) : "Unavailable"}
      </div>
      <p className="hx-stat-label">
        post views{film.snapshot && " · " + date(film.snapshot)}
      </p>
      {comparable && (
        <div className="hx-comparison">
          <h4>{film.platform} views in this collection</h4>
          {[
            [film.company, film.views],
            [film.platform + " median", median],
          ].map(([label, count]) => (
            <div className="hx-comparison-row" key={label}>
              <div>
                <span>{label}</span>
                <b>{compact(count)}</b>
              </div>
              <div className="hx-track">
                <span style={{ width: (count / max) * 100 + "%" }} />
              </div>
            </div>
          ))}
          <p>
            Ranked {rank} of {counts.length} {film.platform} posts with recorded
            views. Distribution and timing both shape that number.
          </p>
        </div>
      )}
      <dl className="hx-engagement">
        {Object.entries(film.engagement || {})
          .filter(([, v]) => Number.isFinite(v))
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v.toLocaleString("en")}</dd>
            </div>
          ))}
      </dl>
      <External href={film.statsUrl || film.source} className="hx-source-link">
        View stats source
      </External>
    </section>
  );
}

function ShareLink() {
  const [state, setState] = useState("");
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  async function share() {
    try {
      await navigator.clipboard.writeText(location.href);
      setState("Copied");
    } catch {
      setState("Select link");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(""), 4500);
  }
  if (state === "Select link")
    return (
      <input
        className="hx-share-input"
        aria-label="Shareable film link"
        readOnly
        value={location.href}
        autoFocus
        onFocus={(e) => e.target.select()}
      />
    );
  return (
    <button className="hx-share" onClick={share}>
      {state ? <Check size={14} /> : <Link size={14} />}
      <span aria-live="polite">{state || "Copy film link"}</span>
    </button>
  );
}

function discoveryLabel(href) {
  const host = URL.canParse(href)
    ? new URL(href).hostname.replace(/^www\./, "")
    : "";
  return (
    {
      "launchvideo.com": "Atomik launch directory",
      "launchtape.com": "LaunchTape",
      "sociallcapital.com": "Social Capital",
      "shownmedia.com": "Shown Media",
    }[host] ||
    host ||
    "Discovery page"
  );
}

function FilmDetail({ film, hooks, index, choose, onBook }) {
  const next = (index + 1) % hooks.length;
  const discovery = [
    ...new Set([film.directory, ...(film.discoveryUrls || [])].filter(Boolean)),
  ];
  return (
    <article id="examples" className="hx-detail">
      <div className="hx-detail-top">
        <a href="#examples">
          <ArrowLeft size={15} /> All examples
        </a>
        <ShareLink />
      </div>
      <header className="hx-detail-heading">
        <div className="hx-film-meta">
          <span className="company-line"><CompanyMark film={film} />{film.company}</span>
          <i aria-hidden="true">/</i>
          <span>{film.launch}</span>
        </div>
        <h1>
          {film.line && !openingStatus(film)
            ? "“" + film.line + "”"
            : film.launch || film.company}
        </h1>
        <div className="hx-detail-meta">
          {["editorial","transcript-review"].includes(film.gradingMethod) && <span>{scoreType(film, true)}</span>}
          {film.pattern && <strong>{film.pattern}</strong>}
          {film.sector && <span>{film.sector}</span>}
          {film.date && <span>{date(film.date)}</span>}
        </div>
      </header>
      <div className="hx-detail-layout">
        <div className="hx-detail-main">
          <FilmPlayer film={film} />
          {(film.take || film.read || film.editorialAnnotation || film.visual || film.fix) && (
            <section className="hx-panel hx-reading">
              <h2>
                {film.gradingMethod === "transcript-review" ? "What the transcript does" : film.gradingMethod === "local-rubric"
                  ? "What the words suggest"
                  : "What the opening does"}
              </h2>
              {film.gradingMethod === "transcript-review" && <p className="hx-review-context">AI reviewed the source transcript. Play the film to hear the delivery and see the first shot.</p>}
              {film.gradingMethod === "editorial" && <p className="hx-review-context">An AI-assisted seed close reading of the original film and its opening words.</p>}
              {(film.take || film.read) && (film.take || film.read) !== film.editorialAnnotation?.move && <p>{film.take || film.read}</p>}
              {film.editorialAnnotation && (
                <div className="hx-technique-note">
                  {film.techniques?.length > 0 && <><h3>{film.techniques.every(t => t.id === "no-clear-move") ? "What the transcript leaves open" : "Techniques in this opening"}</h3>
                    <dl>{film.techniques.map(t => <div key={t.id}><dt>{t.label}</dt><dd>{t.definition}</dd></div>)}</dl></>}
                  {film.editorialAnnotation.cue && <blockquote>“{film.editorialAnnotation.cue}”</blockquote>}
                  {film.editorialAnnotation.move && <p>{film.editorialAnnotation.move}</p>}
                  {film.editorialAnnotation.caveat && <><h3>What to watch for</h3>
                    <p>{film.editorialAnnotation.caveat}</p></>}
                </div>
              )}
              {film.visual && (
                <>
                  <h3>On screen</h3>
                  <p>{film.visual}</p>
                </>
              )}
              {film.fix && (
                <>
                  <h3>One edit to try</h3>
                  <p>{film.fix}</p>
                </>
              )}
            </section>
          )}
          <div className="hx-sources">
            <h3>Film sources</h3>
            <div>
              <External href={film.productUrl || film.product || film.website}>
                Visit {film.company}
              </External>
              <External href={film.source}>Original post</External>
              {film.embedUrl && (
                <External href={film.embedUrl}>{film.platform} player</External>
              )}
              {discovery.map((href) => (
                <External key={href} href={href}>
                  {discoveryLabel(href)}
                </External>
              ))}
            </div>
          </div>
        </div>
        <aside
          className="hx-detail-side"
          aria-label="Film score and performance"
        >
          <Scorecard
            scores={film.scores}
            reasons={film.reasons}
            label={scoreType(film, scoreValues(film.scores))}
            note={
              (film.scoreNote !== film.editorialAnnotation?.caveat && film.scoreNote) ||
              (film.gradingMethod === "transcript-review" && film.reviewModel && "Transcript review by " + film.reviewModel + ".") ||
              film.scoreSource ||
              (!scoreValues(film.scores)
                ? openingStatus(film) ||
                  "This film is awaiting a scored review."
                : undefined)
            }
          />
          <PostStats film={film} hooks={hooks} />
        </aside>
      </div>
      <ShownInvite variant="film" onBook={onBook} />
      {hooks.length > 1 && (
        <a
          className="hx-next"
          href={"#film/" + hooks[next].id}
          onClick={(e) => goToFilm(e, next, choose)}
        >
          <span>
            Next opening <strong>{hooks[next].company}</strong>
          </span>
          <ArrowRight size={20} />
        </a>
      )}
    </article>
  );
}

export function Examples({
  hooks,
  index = 0,
  choose,
  detail = false,
  onBook,
  film,
}) {
  const [browse, setBrowse] = useState(readGalleryState);
  useEffect(() => {
    try {
      sessionStorage.setItem(galleryStateKey, JSON.stringify(browse));
    } catch {
      // Search and pagination still work using the component's state.
    }
  }, [browse]);
  if (detail && hooks[index])
    return (
      <FilmDetail
        key={hooks[index].id}
        film={film || hooks[index]}
        hooks={hooks}
        index={index}
        choose={choose}
        onBook={onBook}
      />
    );
  return (
    <Gallery
      hooks={hooks}
      choose={choose}
      browse={browse}
      setBrowse={setBrowse}
      onBook={onBook}
    />
  );
}
export function Research({ examples, onCancel }) {
  const [motion, setMotion] = useState(
    () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  return (
    <section
      className="research"
      aria-label="Analysis in progress"
      aria-busy="true"
    >
      <div className="research-head">
        <span role="status">
          <ScanLine size={17} /> Reviewing your opening…
        </span>
        <button onClick={onCancel}>Cancel</button>
      </div>
      <div className={"research-reel " + (motion ? "moving" : "")}>
        {examples.map((h) => (
          <figure key={h.id}>
            {motion && h.video ? (
              <video
                src={h.video}
                poster={h.poster}
                muted
                autoPlay
                playsInline
                preload="none"
                onTimeUpdate={(e) => {
                  if (e.currentTarget.currentTime > 4)
                    e.currentTarget.currentTime = 0;
                }}
              />
            ) : h.poster ? (
              <img src={h.poster} alt="" />
            ) : null}
            <figcaption>{h.company}</figcaption>
          </figure>
        ))}
      </div>
      <div className="research-foot">
        <small>
          {examples.length} archive previews · {rubric.length} criteria
        </small>
        <button
          onClick={() => setMotion(!motion)}
          aria-label={motion ? "Pause preview motion" : "Play preview motion"}
        >
          {motion ? <Pause size={14} /> : <Play size={14} />}
        </button>
      </div>
    </section>
  );
}
export function Method() {
  return (
    <details className="method" id="method">
      <summary>
        How it works <ChevronDown size={15} />
      </summary>
      <div className="method-sheet">
        <div className="method-intro">
          <h3>One opening, six questions.</h3>
          <p>Paste your first line and tell us what you make. We score the words and pull up to two openings from the archive for comparison.</p>
          <p>A rewrite has to beat your original in two blind comparisons. If either one ties, your words stay.</p>
        </div>
        <dl>{rubric.map(([name, question]) => <div key={name}><dt>{name}</dt><dd>{question}</dd></div>)}</dl>
      </div>
    </details>
  );
}
