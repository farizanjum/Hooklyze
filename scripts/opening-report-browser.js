const d = JSON.parse(document.getElementById('data').textContent), $ = id => document.getElementById(id), perPage = 25;
let page = 0;
const el = (tag, txt, cls) => { const n = document.createElement(tag); if (txt != null)
    n.textContent = txt; if (cls)
    n.className = cls; return n; };
const opt = (select, val, label) => { const o = el('option', label); o.value = val; $(select).append(o); };
const method = r => r.collection === 'Film and text' ? 'Film and transcript review' : 'Transcript-only review';
const goal = r => r.recommended ? 'Positive example' : 'Teaching case';
const clock = n => Number(n).toFixed(2).replace(/\.?0+$/, '') || '0';
const openLink = (label, url) => { const a = el('a', label); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
function hashId() { try {
    return decodeURIComponent(location.hash.slice(1));
}
catch {
    return '';
} }
const initial = new URLSearchParams(location.search).get('film') || hashId();
const reviewed = new Map(d.sample.map(n => [n.id, n]));
const warningIds = new Set(d.warnings.flatMap(w => w.ids));
const transcriptionDifferences = {
    "wispr-flow-3": "Raw Whisper says “Whisperflow” and “anyway.” The archive uses Wispr Flow and the caption-backed “anywhere.”",
    "1password-for-agents": "The raw transcript renders the brand as “One Password.” The archive uses 1Password.",
    "beehiiv": "The raw transcript spells the brand “beehive.” The archive uses beehiiv.",
    "synphony-launch-86eb78": "The raw transcript renders the opening as “Symphony will bring” and later uses “were wasted.” The archive follows the publisher’s captions for the name and wording.",
    "hypercubic-launch-492e83": "The raw transcript renders the speaker’s first name as Ayush. The archive uses Aayush.",
    "opendirectory": "The raw transcript splits “Open Directory” into two words. The archive uses OpenDirectory.",
    "meridian-visibility": "The raw transcript differs on the crew interruption and shop name. The archive records a burned-in caption correction for those words."
};
$('summary').textContent = d.rows.length.toLocaleString() + ' launch openings. ' + d.originalCount + ' earlier AI-assisted editorial reviews draw on opening words and the film sequence. ' + d.catalogCount.toLocaleString() + ' newer model reviews use the published opening transcript alone.';
for (const [id, any] of [['tech', 'All techniques'], ['scope', 'Both methods'], ['use', 'All examples']])
    opt(id, '', any);
for (const [id, t] of Object.entries(d.taxonomy).sort((a, b) => a[1].label.localeCompare(b[1].label)))
    opt('tech', id, t.label);
for (const [v, l] of [['Film and text', 'Film and transcript'], ['Transcript only', 'Transcript only']])
    opt('scope', v, l);
for (const v of ['Positive example', 'Teaching case', 'Qualitatively checked'])
    opt('use', v, v);
function paragraph(host, s) { host.append(el('p', s)); }
function addAudit() {
    const host = $('audit');
    paragraph(host, 'Every review was joined to its source film by ID. The audit checked the exact catalog opening, the transcript segments and timestamps, one or two known techniques, a source-grounded cue, six scores from 1 to 5, six distinct reasons, a move, a caveat, and recorded source links. ' + d.errors.length + ' structural errors.');
    paragraph(host, 'The newer reviews were made without previous grades, view counts or company-site claims. The browser shows the new ratings throughout. A recommendation means the reviewer identified a transferable move. Teaching cases include weaknesses, ambiguous fragments and openings that depend on another shot.');
    if (d.sourceAudit)
        paragraph(host, 'For all ' + d.sourceAudit.checked.toLocaleString() + ' newer reviews, the saved excerpt also matched the beginning of the independently stored directory or caption transcript, segment by segment. Times were checked within 0.025 seconds. Source snapshot ' + d.sourceAudit.fingerprint.slice(0, 16) + '.');
    if (d.editorialAudit)
        paragraph(host, 'All ' + d.editorialAudit.checked + ' earlier passages were compared with their raw Whisper transcripts. After normalizing case and punctuation, ' + d.editorialAudit.exact + ' matched word for word. ' + d.editorialAudit.differences.length + ' include editorial wording or name differences. Each affected card identifies the difference in provenance and retains the archive’s published opening.');
    paragraph(host, 'Directory captions and automatic speech recognition can omit dialogue, mishear names, or start late. Stored source links were validated as URLs. This audit did not replay all 1,110 films, recheck link availability, measure retention, or validate claims made by speakers.');
    const late = d.rows.filter(r => r.start > 5).length;
    paragraph(host, 'Each record has a distinct publisher post. ' + late + ' opening transcript' + (late === 1 ? ' starts' : 's start') + ' more than five seconds into the source film. Opening times mark the stored excerpt. LinkedIn caption links can expire; the original post is linked alongside them.');
    paragraph(host, 'New text reviews by recorded model: ' + Object.entries(d.models).map(([k, v]) => k + ' (' + v + ')').join(', ') + '.');
    if (d.warnings.length)
        paragraph(host, d.warnings.length + ' repeated-opening group(s): ' + d.warnings.map(w => w.ids.join(' / ')).join('; ') + '. Each film retains its own source.');
    const scoring = el('details');
    scoring.append(el('summary', 'What each score means'));
    d.rubric.forEach(([name, question, low, high]) => paragraph(scoring, name + ' · ' + question + '  1/5: ' + low + '  5/5: ' + high));
    host.append(scoring);
    const sub = el('details');
    sub.append(el('summary', d.sample.length + ' sampled openings with qualitative QA notes'));
    paragraph(sub, 'The deterministic sample spans techniques, both review methods, positive and teaching examples, and short, high- and low-scoring entries. A separate audit pass compared the stored reviews with their opening words. Codex also wrote some first-pass cards, so a sample note can be a second reading by the same reviewer. The sample cannot estimate an archive-wide error rate.');
    d.sample.forEach(s => { const r = d.rows.find(x => x.id === s.id), p = el('p', null, 'sample'); const a = el('a', r.company + ' · ' + r.launch); a.href = '#' + encodeURIComponent(s.id); a.addEventListener('click', e => { e.preventDefault(); jump(s.id); }); p.append(a, document.createTextNode(' — ' + s.note)); sub.append(p); });
    host.append(sub);
    paragraph(host, 'Review snapshot ' + d.fingerprint + '.');
}
function card(r) {
    const det = el('details', null, 'card'), sum = el('summary');
    det.dataset.film = r.id;
    sum.append(el('div', r.company + ' / ' + r.launch, 'counter'), el('div', r.line, 'spoken'), el('div', goal(r) + ' · ' + r.tags.map(t => d.taxonomy[t].label).join(' / ') + ' · ' + method(r), 'tags'));
    det.append(sum);
    det.addEventListener('toggle', () => {
        if (!det.open || det.dataset.built)
            return;
        det.dataset.built = '1';
        det.append(el('p', 'Opening ' + clock(r.start) + '–' + clock(r.end) + 's · film ' + clock(r.duration) + 's', 'facts'), el('h3', 'Cue'), el('p', '“' + r.cue + '”'), el('h3', 'What the opening does'), el('p', r.move), el('h3', 'Where it falls short or needs context'), el('p', r.caveat));
        const glossary = el('details');
        glossary.append(el('summary', r.tags.length === 1 ? 'Technique definition' : 'Technique definitions'));
        r.tags.forEach(t => paragraph(glossary, d.taxonomy[t].label + ' · ' + d.taxonomy[t].definition));
        det.append(glossary);
        det.append(el('h3', 'Scorecard'));
        d.axes.forEach((k, i) => { const row = el('div', null, 'score'); row.append(el('strong', k), el('span', r.scores[i] + '/5', 'val'), el('span', r.reasons[i])); det.append(row); });
        const p = el('p', null, 'facts');
        p.textContent = [r.scoreSource, r.model, r.version].filter(Boolean).join(' · ');
        det.append(p, el('p', r.provenance));
        if (d.editorialAudit?.differences.includes(r.id))
            det.append(el('p', 'Transcript comparison · ' + (transcriptionDifferences[r.id] || 'Opening words differ from the raw transcription.'), 'note'));
        if (r.auditNote)
            det.append(el('p', 'Audit revision · ' + r.auditNote, 'note'));
        if (warningIds.has(r.id))
            det.append(el('p', 'This opening text also appears in another film record.', 'note'));
        if (reviewed.has(r.id))
            det.append(el('p', 'Qualitative check · ' + reviewed.get(r.id).note, 'note'));
        const links = el('div', null, 'links');
        links.append(openLink('Source post', r.source), openLink(r.directory === r.transcript ? 'Directory and transcript' : 'Directory record', r.directory));
        if (r.transcript && r.transcript !== r.directory)
            links.append(openLink('Transcript source', r.transcript));
        const a = el('a', 'Link to this entry');
        a.href = '#' + encodeURIComponent(r.id);
        a.addEventListener('click', e => { e.preventDefault(); history.replaceState(null, '', '#' + encodeURIComponent(r.id)); });
        links.append(a);
        det.append(links);
    });
    return det;
}
function refresh() {
    const q = $('q').value.trim().toLowerCase(), t = $('tech').value, s = $('scope').value, u = $('use').value;
    const matches = d.rows.filter(r => (!t || r.tags.includes(t)) && (!s || r.collection === s) && (!u || (u === 'Qualitatively checked' ? reviewed.has(r.id) : goal(r) === u)) && (!q || [r.company, r.launch, r.line, r.id].some(v => v.toLowerCase().includes(q))));
    const pages = Math.max(1, Math.ceil(matches.length / perPage));
    page = Math.min(Math.max(page, 0), pages - 1);
    $('count').textContent = matches.length ? matches.length.toLocaleString() + ' matches · page ' + (page + 1) + ' of ' + pages : 'No matching openings';
    $('prev').disabled = page === 0;
    $('next').disabled = page >= pages - 1;
    const host = $('rows');
    host.replaceChildren(...matches.slice(page * perPage, (page + 1) * perPage).map(card));
    if (!matches.length)
        host.append(el('p', 'Try another phrase or clear a filter.', 'empty'));
    return matches;
}
function jump(id) { const n = d.rows.findIndex(r => r.id === id); if (n < 0)
    return; for (const key of ['q', 'tech', 'scope', 'use'])
    $(key).value = ''; page = Math.floor(n / perPage); refresh(); const target = Array.from($('rows').children).find(c => c.dataset.film === id); target.open = true; target.scrollIntoView({ block: 'start' }); history.replaceState(null, '', '#' + encodeURIComponent(id)); }
for (const key of ['q', 'tech', 'scope', 'use'])
    $(key).addEventListener(key === 'q' ? 'input' : 'change', () => { page = 0; refresh(); });
$('prev').onclick = () => { page--; refresh(); };
$('next').onclick = () => { page++; refresh(); };
addAudit();
refresh();
if (initial)
    jump(initial);
window.addEventListener('hashchange', () => jump(hashId()));
