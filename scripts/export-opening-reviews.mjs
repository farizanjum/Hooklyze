import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rubric } from "../src/rubric.js";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const axes = rubric.map(([name]) => name);
const digest = text => createHash("sha256").update(text).digest("hex");
const folded = text => String(text || "").normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const read = filename => JSON.parse(readFileSync(filename, "utf8").replace(/^\uFEFF/, ""));
const isText = value => typeof value === "string" && Boolean(value.trim());
const validLink = value => { try {
    return ["https:", "http:"].includes(new URL(value).protocol);
}
catch {
    return false;
} };
const hasSix = (items, predicate) => Array.isArray(items) && items.length === 6 && items.every(predicate);
const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
export function auditCorpus(originals, catalog, reviews, taxonomy) {
    const errors = [], warnings = [], allIds = new Set(), posts = new Set(), indexed = new Map(), duplicates = new Map(), models = new Map(), rows = [];
    const fail = (id, issue) => errors.push({ id, issue });
    for (const review of reviews) {
        if (!isText(review?.id) || indexed.has(review.id))
            fail(review?.id || "(missing ID)", "Missing or repeated catalog review ID.");
        else
            indexed.set(review.id, review);
    }
    for (const [films, collection] of [[originals, "Film and text"], [catalog, "Transcript only"]]) {
        for (const film of films) {
            const id = film.id, bulk = collection === "Transcript only";
            if (!isText(id) || allIds.has(id))
                fail(id, "Missing or repeated film ID.");
            allIds.add(id);
            const review = bulk ? indexed.get(id) : { ...film.editorialAnnotation, scores: film.scores, reasons: film.reasons };
            if (!review) {
                fail(id, "No new catalog review for this film.");
                continue;
            }
            if (bulk) {
                indexed.delete(id);
                if (review.line !== film.line)
                    fail(id, "Reviewed opening differs from source catalog text.");
                if (!isText(review.reviewModel) || !isText(review.reviewVersion))
                    fail(id, "Missing review model or version.");
                else
                    count(models, review.reviewModel);
            }
            if (!isText(film.line))
                fail(id, "Missing source opening.");
            if (!isText(film.company) || !isText(film.launch))
                fail(id, "Missing launch identity.");
            if (!validLink(film.source) || !validLink(film.directory))
                fail(id, "Missing or malformed source post or directory URL.");
            if (posts.has(film.source))
                fail(id, "Source post is already assigned to another film.");
            posts.add(film.source);
            if (bulk && validLink(film.directory)) {
                const page = new URL(film.directory), slug = page.pathname.split("/").filter(Boolean).at(-1);
                if (page.hostname === "www.launchvideo.com" && (id !== "catalog-" + slug || film.transcriptUrl !== film.directory))
                    fail(id, "Stored LaunchVideo transcript or record ID points to a different directory entry.");
                if (page.hostname === "www.launchtape.com" && id !== "catalog-launchtape-" + slug)
                    fail(id, "Stored LaunchTape record ID points to a different directory entry.");
            }
            if (!isText(film.transcriptSource) || (bulk && !validLink(film.transcriptUrl)))
                fail(id, "Missing transcript provenance.");
            const segs = film.openingSegments;
            if (!Array.isArray(segs) || !segs.length)
                fail(id, "No opening segments.");
            else {
                if (folded(segs.map(s => s.text).join(" ")) !== folded(film.line))
                    fail(id, "Opening does not reassemble from source transcript segments.");
                if (segs.some((s, i) => !isText(s.text) || !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end < s.start || (i > 0 && s.start < segs[i - 1].end - .1)))
                    fail(id, "Invalid, reversed or overlapping segment timestamps.");
                if (!Number.isFinite(film.hookEnd) || !Number.isFinite(film.duration) || film.duration <= 0 || Math.abs(segs.at(-1).end - film.hookEnd) > .15 || film.hookEnd > film.duration + .5)
                    fail(id, "Opening boundary conflicts with source duration or final segment.");
            }
            if (!Array.isArray(review.techniqueIds) || review.techniqueIds.length < 1 || review.techniqueIds.length > 2 || new Set(review.techniqueIds).size !== review.techniqueIds.length || review.techniqueIds.some(t => !Object.hasOwn(taxonomy, t)))
                fail(id, "Expected one or two distinct known techniques.");
            if (!isText(film.line) || !isText(review.cue) || !(bulk ? film.line.includes(review.cue) : folded(film.line).includes(folded(review.cue))))
                fail(id, "Evidence cue is not a contiguous passage in the opening.");
            if (![review.move, review.caveat].every(isText) || typeof review.recommendedExample !== "boolean")
                fail(id, "Missing description of technique, caveat, or recommendation.");
            if (review.techniqueIds?.includes("no-clear-move") && (review.recommendedExample || review.techniqueIds.length !== 1))
                fail(id, "Insufficient evidence is paired with another technique or a positive recommendation.");
            if (!hasSix(review.scores, n => Number.isInteger(n) && n >= 1 && n <= 5))
                fail(id, "Expected six integer scores in the range 1–5.");
            if (!hasSix(review.reasons, isText) || new Set(review.reasons?.map(folded)).size !== 6)
                fail(id, "Expected six distinct, nonempty explanations.");
            const key = folded(film.line);
            if (!duplicates.has(key))
                duplicates.set(key, []);
            duplicates.get(key).push(id);
            rows.push({ id, company: film.company, launch: film.launch, line: film.line, source: film.source, directory: film.directory, transcript: film.transcriptUrl || "", provenance: film.transcriptSource,
                start: segs?.[0]?.start, end: film.hookEnd, duration: film.duration, collection, model: bulk ? review.reviewModel : "", version: bulk ? review.reviewVersion : film.scoringVersion,
                scoreSource: bulk ? "Model review of the exact published opening transcript" : film.scoreSource, auditNote: review.auditNote || "", tags: review.techniqueIds,
                cue: review.cue, move: review.move, caveat: review.caveat, recommended: review.recommendedExample, scores: review.scores, reasons: review.reasons });
        }
    }
    for (const id of indexed.keys())
        fail(id, "Review does not match a catalog film.");
    for (const ids of duplicates.values())
        if (ids.length > 1)
            warnings.push({ ids, issue: "These records share an opening transcript." });
    return { rows, errors, warnings, models: Object.fromEntries(models) };
}
// Selection is deterministic and spans both review methods, labels, intended uses and score extremes.
export function verifySourceCapture(film, capture) {
    const source = capture.transcript_segments;
    if (!Array.isArray(source) || source.length < film.openingSegments.length || capture.directory !== film.directory)
        throw Error(film.id + ": missing opening segments or mismatched captured directory.");
    if (capture.nativeCaptions && capture.nativeCaptions !== film.transcriptUrl)
        throw Error(film.id + ": caption URL differs from the source capture.");
    // Publisher links sometimes switch between twitter.com and x.com or include tracking parameters.
    if (capture.launch_url && film.sourcePostId && !new URL(capture.launch_url).pathname.split("/").includes(film.sourcePostId))
        throw Error(film.id + ": publisher post ID differs from the directory capture.");
    for (const [index, segment] of film.openingSegments.entries()) {
        const raw = source[index];
        if (!Number.isFinite(raw?.start) || !Number.isFinite(raw?.end) || folded(raw.text) !== folded(segment.text) ||
            Math.abs(raw.start - segment.start) > 0.025 || Math.abs(raw.end - segment.end) > 0.025)
            throw Error(film.id + ": segment " + (index + 1) + " differs from the start of the captured transcript.");
    }
}
export function auditCapturedSources(catalog, directory) {
    const receipts = [];
    for (const film of catalog) {
        const slug = film.id.replace(/^catalog-/, "");
        if (!/^[a-z0-9-]+$/i.test(slug)) throw Error("Invalid capture ID: " + film.id);
        const raw = readFileSync(resolve(directory, slug + ".json"), "utf8");
        verifySourceCapture(film, JSON.parse(raw.replace(/^\uFEFF/, "")));
        receipts.push(film.id + " " + digest(raw));
    }
    return { checked: receipts.length, fingerprint: digest(receipts.sort().join("\n")) };
}
// Two earlier source downloads kept the publisher's slug as their local filename.
const transcriptionAliases = { "polar-for-gtm": "polar-browser-2-2", "moda-design-agent": "moda-design" };
const wordTokens = line => folded(line).match(/[\p{L}\p{N}_]+/gu) || [];
export function auditEditorialSources(originals, directory) {
    const differences = [], receipts = [];
    for (const film of originals) {
        const slug = transcriptionAliases[film.id] || film.id;
        if (!/^[a-z0-9-]+$/i.test(slug)) throw Error("Invalid transcription ID: " + slug);
        const raw = readFileSync(resolve(directory, slug + "-transcription", "transcript.json"), "utf8");
        const transcript = JSON.parse(raw.replace(/^\uFEFF/, ""));
        if (!Array.isArray(transcript.segments) || !transcript.segments.length) throw Error(film.id + ": missing raw transcription.");
        const published = wordTokens(film.line), source = wordTokens(transcript.segments.map(s => s.text).join(" "));
        if (published.some((word, index) => word !== source[index])) differences.push(film.id);
        receipts.push(film.id + " " + digest(raw));
    }
    return { checked: receipts.length, exact: receipts.length - differences.length, differences, fingerprint: digest(receipts.sort().join("\n")) };
}
export function selectSample(rows) {
    const selected = new Map(), ordered = [...rows].sort((a, b) => digest(a.id).localeCompare(digest(b.id)));
    const include = (row, basis) => { if (row && !selected.has(row.id))
        selected.set(row.id, { id: row.id, basis, hash: digest(JSON.stringify(row)).slice(0, 16) }); };
    for (const tag of [...new Set(rows.flatMap(x => x.tags))].sort())
        include(ordered.find(r => r.tags.includes(tag)), "Technique coverage");
    for (const collection of ["Film and text", "Transcript only"])
        for (const rec of [true, false]) {
            const stratum = ordered.filter(r => r.collection === collection && r.recommended === rec);
            const avg = r => r.scores.reduce((a, b) => a + b, 0);
            include(stratum.toSorted((a, b) => avg(a) - avg(b))[0], "Low end of score distribution");
            include(stratum.toSorted((a, b) => avg(b) - avg(a))[0], "High end of score distribution");
            include(stratum.toSorted((a, b) => a.line.length - b.line.length)[0], "Shortest opening in group");
        }
    for (const model of [...new Set(rows.map(r => r.model).filter(Boolean))].sort())
        include(ordered.find(r => r.model === model), "Reviewer coverage");
    return [...selected.values()];
}
const css = `
:root{color-scheme:light;--paper:#f6f6ef;--ink:#172221;--sub:#495b57;--rule:#c5cec3;--green:#d5ef75}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--paper);font:16px/1.45 system-ui,sans-serif}main{width:min(1100px,100%);margin:auto;padding:36px clamp(16px,4vw,62px) 80px}h1{font-size:clamp(2.4rem,7vw,4.5rem);line-height:.99;letter-spacing:-.065em;margin:.35em 0}h2{font-size:1.55rem;letter-spacing:-.035em}h3,h4,p{margin:.55em 0}a{color:#13594e;text-underline-offset:.15em}summary{cursor:pointer}code,.eyebrow,.facts,.counter,.page{font:600 .8rem/1.5 ui-monospace,monospace}.eyebrow{letter-spacing:.11em;text-transform:uppercase}header{border-bottom:2px solid;padding-bottom:24px}.intro{max-width:71ch;color:var(--sub)}.bar,.pages,.links{display:flex;gap:12px;flex-wrap:wrap;align-items:end}.bar{margin:24px 0 8px}label{display:grid;gap:4px;font-size:.84rem;font-weight:650;flex:1 1 140px}label:first-child{flex:2 1 230px}input,select,button{background:white;color:var(--ink);border:1px solid #8d9c95;border-radius:4px;padding:.6rem;font:inherit;min-height:40px;max-width:100%}button{cursor:pointer}button:disabled{opacity:.45;cursor:default}.pages{justify-content:space-between;align-items:center;margin:12px 0}.cards{border-top:1px solid var(--ink)}.card{padding:14px 0;border-bottom:1px solid var(--rule)}.card>summary{display:block;position:relative;padding-right:36px}.card>summary:after{content:'+';position:absolute;right:6px;top:0;font-size:24px}.card[open]>summary:after{content:'−'}.counter,.facts{color:var(--sub)}.spoken{font-size:clamp(1.05rem,2.4vw,1.35rem);font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere;white-space:pre-line}.tags{color:var(--sub);font-size:.85rem}.tag{display:inline-block;margin:.4em .5em .15em 0;background:#e8edde;padding:2px 7px;border-radius:3px}.score{display:grid;grid-template-columns:minmax(115px,1fr) 46px 2.8fr;gap:10px;border-top:1px solid var(--rule);padding:.5em 0}.val{font-variant-numeric:tabular-nums;font-weight:bold}.links{margin:12px 0}.qa{margin:18px 0;border:1px solid var(--rule);padding:14px}.qa>summary{font-weight:700}.note{background:#eaf1dc;border-left:3px solid #758d37;padding:9px 12px;margin:.75rem 0}.skip{position:absolute;left:-9999px}.skip:focus{left:0}.empty{padding:20px 0}.facts{margin:.8em 0}.qa ul{padding-left:1.3rem}.sample{margin:.6em 0}.active{background:var(--green)}:focus-visible{outline:3px solid #0b6d54;outline-offset:3px}@media(max-width:620px){main{padding-top:20px}.score{grid-template-columns:1fr auto}.score>span:last-child{grid-column:1 / -1}.bar{gap:8px}}
`;
export function render(data) {
    const browserScript = readFileSync(new URL("./opening-report-browser.js", import.meta.url), "utf8");
    const packed = JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hooklyze · All opening reviews</title><style>${css}</style><body><a class="skip" href="#browse">Skip to opening reviews</a><main>
<header><div class="eyebrow">Hooklyze / archive</div><h1>All opening reviews</h1><p class="intro" id="summary"></p><p class="intro">Open any entry to see the exact cue, all six scores, the reasoning, and the limits of the example. Search and filters work offline. Source links open the publisher’s page.</p></header>
<details class="qa"><summary>What was checked?</summary><div id="audit"></div></details>
<section id="browse" aria-label="Review browser"><div class="bar"><label>Find a film or phrase<input type="search" id="q" placeholder="Company, launch, or spoken words"></label><label>Technique<select id="tech"></select></label><label>Review method<select id="scope"></select></label><label>Use<select id="use"></select></label></div><div class="pages"><p id="count" class="page" aria-live="polite"></p><span><button id="prev">Previous</button> <button id="next">Next</button></span></div><div id="rows" class="cards"></div></section></main>
<script type="application/json" id="data">${packed}</script><script>
${browserScript}
</script></body></html>`;
}
function run() {
    const args = process.argv.slice(2), option = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
    const data = resolve(root, "data"), originals = read(resolve(data, "hooks.json")), catalog = read(resolve(data, "catalog.json")), reviews = read(resolve(data, "catalog-reviews.json")), taxonomy = read(resolve(data, "techniques.json"));
    const audited = auditCorpus(originals, catalog, reviews, taxonomy);
    if (args.includes("--expect-count") && audited.rows.length !== Number(option("--expect-count")))
        throw Error("Unexpected release count: " + audited.rows.length);
    if (audited.errors.length) {
        console.error(JSON.stringify(audited.errors.slice(0, 30), null, 2));
        throw Error(audited.errors.length + " structural issue(s) must be resolved before export.");
    }
    const sample = selectSample(audited.rows);
    if (args.includes("--sample")) {
        const ids = new Map(sample.map(r => [r.id, r]));
        const payload = audited.rows.filter(r => ids.has(r.id)).map(r => ({ ...r, basis: ids.get(r.id).basis, hash: ids.get(r.id).hash }));
        writeFileSync(resolve(option("--sample")), JSON.stringify(payload, null, 2));
        console.log(payload.length + " sample rows.");
        return;
    }
    const notes = read(resolve(option("--notes", resolve(root, "scripts", "opening-audit-sample.json"))));
    for (const item of sample) {
        const note = notes.find(n => n.id === item.id);
        if (!note || note.hash !== item.hash || !isText(note.note))
            throw Error("Missing or stale qualitative check for " + item.id);
        item.note = note.note;
    }
    const fingerprint = digest(JSON.stringify(audited.rows)).slice(0, 16);
    const destination = resolve(option("--out", resolve(root, "..", "Hooklyze — All Opening Reviews.html")));
    const sourceAudit = args.includes("--source-cache") ? auditCapturedSources(catalog, resolve(option("--source-cache"))) : null;
    const editorialAudit = args.includes("--editorial-source-cache") ? auditEditorialSources(originals, resolve(option("--editorial-source-cache"))) : null;
    writeFileSync(destination, render({ ...audited, sourceAudit, editorialAudit, axes, rubric, taxonomy, sample, fingerprint, originalCount: originals.length, catalogCount: catalog.length }));
    console.log(JSON.stringify({ destination, reviews: audited.rows.length, errors: audited.errors.length, duplicateGroups: audited.warnings.length, qualitativeChecks: sample.length, fingerprint }));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    run();
