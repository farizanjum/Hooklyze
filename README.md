# Hooklyze

![Hooklyze and its six-part opening scorecard](docs/banner.png)

[Open Hooklyze](https://hookyzer.fariz.tech/)

Paste the first words of a launch video, then enter a website or describe the product. Hooklyze scores the original, explains whether to keep or edit it, and links comparable launch films. A keep decision returns the submitted wording exactly.

## Run

Use Node.js 24.22.0, which is also the runtime for CI and the Cloudflare CLI.

```sh
npm ci
npm run build
npm start
```

Open [the local app](http://127.0.0.1:4177). Set `GROQ_API_KEY` in the server process environment to enable hosted reviews. Run `npm test` for the Node suite. `npm run dev` uses Vite with the API proxied to the Node server on port 4177.

## Production

The Cloudflare Worker serves the React site, the public film index, and the review API. Its SQLite-backed Durable Object handles reference search, request counters, and feedback. Building the app generates the SQLite seed from the reviewed film sources. Customer feedback lives in the Cloudflare database. A Pages service binding serves the Worker on the custom domain. See the [deployment and security notes](docs/deployment.md) and [domain runbook](docs/domain.md).

## Product research and review

Hooklyze scores the draft alone and checks any factual conflict against the brief. Qwen on Groq grades the line. GPT-OSS-120B independently checks whether the words contain a specific defect. A line that depends on the first shot can get a follow-up question. A material edit must win a blind comparison in both orders. A disagreement keeps the exact words. An unavailable judge produces an incomplete review with the draft intact.

The reference library combines an indexed film archive with a growing pool of voluntarily shared openings. A contextual bandit chooses between a subject match and a technique match. A real vote rewards or penalizes the strategy shown for that review. Saving a line as a technique example requires opting in through the sharing box. Community entries carry preference provenance. See the [reviewer guide](server/README.md) for scoring, rewards, and storage.

## Film library

Browse 1,110 launch films from 1,072 X posts and 38 LinkedIn posts. The gallery reports the number of reviewed films from the records served at runtime. Each film’s detail page identifies how its opening was reviewed. Search a company, line or technique, or choose a named technique and combine it with an industry or hook pattern. Each card links to the native film, source-timed opening, six scores with reasons and available post statistics.

The 23 seed films have AI-assisted close readings of individually checked openings, with the first shot discussed where evidence supports it. The other 1,087 films use sourced opening passages. Their AI transcript reviews quote a cue, explain the writing move and its limits, and score the words on six dimensions. A review can mark “Insufficient opening evidence” when the wording offers no reusable technique. They cannot verify timing, delivery or on-screen action. The intake checks post and media identity and a native video response. An entry still carrying a legacy text-cue estimate keeps that label until a completed review is available. [Seed records](data/hooks.json) · [Catalog sources](data/catalog.json) · [Intake scoring guide](scripts/enrichment.md)

The Node server serves a compressed gallery index and loads the full breakdown for the selected film. Original videos stream from their publishers. Gallery covers are locally optimized stills. See the [intake workflow](scripts/ingest.md) to regenerate or expand the catalog.

The background filmstrip plays silent excerpts from Slash, Wispr Flow, Light Anchor and Replit. One small video supplies all four frames. Visitors can pause it. Reduced-motion visitors get a still, and hidden tabs pause playback. Gallery, contact banner and footer share an outer width.

## Launch inquiry

Reaching the end of a completed review opens the Shown invitation once per browser session. Visitors can dismiss it or open it again with “Talk to Shown.” Its form forwards the visitor’s name, email and optional company website to Shown’s published iClosed booking link only when they continue. Hooklyze keeps these fields in the page and does not store contact submissions on its server. The popup also provides an alternate way to reach Shown after the handoff. [Shown Media](https://shownmedia.com/#book)
