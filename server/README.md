# Hooklyze reviewer

With the configured Groq key, Qwen reads the submitted line and GPT-OSS independently judges the spoken opening with any first-shot description. That editorial call sees anonymous technique definitions; product claims, film quotations and the first grader’s diagnosis are kept out of its input. When an edit is warranted, the reviewer tries to keep the change small. Two separate comparisons give the independent judge the original and alternative in reversed orders with neutral labels. A proposed edit must win both. The result distinguishes a keep, edit, visual follow-up, factual conflict or incomplete review. The optional generation path can compose an opening when there is no draft.

The app stores request counters in `.local/quota.json` and website-read counters alongside it. Drafts and responses stay out of the app logs. Groq handles requests under its own service policies.

On the original laptop the model lives in the workspace's `work/review-engine` folder. `npm start` finds it and starts inference automatically. A cold startup on the test laptop took about one minute. The first review after five idle minutes can also take longer while the model reloads.

## On a fresh Windows x64 machine

From the project directory, prepare the app and the optional model. The model download is about 2.5 GB. The setup script verifies SHA-256 checksums before installation. Keep around 3 GB of disk space available. Vulkan acceleration works with a compatible graphics driver.

```powershell
npm ci
npm run build
& .\server\setup-local.ps1
npm start
```

Open [the app](http://127.0.0.1:4177). The app listens on loopback and talks to a second loopback port, 4181, for inference. A missing or unavailable model returns a disconnected state from `GET /api/status`. The archive works independently.

The setup script accepts `-ModelDirectory` for a different cache location. Set `COLD_OPEN_MODEL_DIR` to that path before starting Node. The cache also contains the pinned Windows binary from [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b12674) and the [quantized Qwen model](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/tree/a06e946bb6b655725eafa393f4a9745d460374c9).

## Direct OpenAI option

Set `OPENAI_API_KEY` in the Node server's environment and restart the app. This is available when Groq is unconfigured and the local override is unset. The server sends each submitted opening and its retrieved examples to OpenAI when someone requests a review. `OPENAI_MODEL` defaults to `gpt-4.1-mini`. The selected model must support strict structured output via Chat Completions. Access and billing follow the account associated with the key.

## Scoring and limits

The server chooses one retrieval strategy per submitted draft. The subject strategy uses SQLite FTS5/BM25 on the hook and product context. The technique strategy searches approved technique examples from the seed close readings and the full transcript review using the opener and diagnosis and can include one voluntarily shared, technique-matched line. At most two examples reach the reviewer through the API. The scorer never sees these comparisons or their post views. Run `node scripts/refresh-references.mjs` after editing the source catalogs.

Run `node server/evaluate.mjs` while the local engine is running to compare its ratings against three hand-written, held-out examples. Each check tests a specific editorial expectation. Use the printed rationales to investigate disagreements.

The keep decision depends on whether there is a specific problem. A three on payoff can be appropriate for an opening that sets up the next shot. A cut can keep the rest verbatim and still needs to win both comparisons. A newly written line must preserve the stance, address the issue and use supported product facts. A tie keeps the original. If product evidence explicitly contradicts a retained claim, the report shows the conflict.

## Preference feedback

The six hook scores are the reviewer’s assessment of the submitted wording. The production reward comes from a writer’s explicit choice on a completed review with an eligible reference exposure. Opening a film, copying a line, viewing the result, or selecting a reason for a vote creates no reward.

`POST /api/feedback` also accepts an optional `reason` of `clarity`, `voice`, `grounding`, or `usefulness`. Omit it or pass `null` to vote without a reason. The same choice can carry any of the four reasons. A reason never changes the reward’s value. The vote, its optional reason, any attributable reward, and an explicitly shared example commit in one SQLite transaction. Original clients and stored votes remain valid. Reasons are fixed categories, and submitting one does not grant permission to share the hook.

The private learning summary and the local `node scripts/evaluate-feedback.mjs` report include `reasons`, a count by vote kind, choice and reason. These counts include voluntary reasons on unattributed votes. Only the exposure-based reward counters affect reference selection.

`POST /api/feedback` accepts a single-use token, choice, and consent. Tokens expire after 30 minutes. Only completed keep and edit decisions offer feedback. A keep marked good or an edit chosen over the original yields reward 1. A keep marked needs work or a rejected edit yields 0. Silence yields no reward. The feedback is attributed to the assigned strategy when its references were presented to the independent reviewer. The policy tracks four contexts using draft length and the presence of a brief. Smoothed reward estimates update the next assignment probabilities; each strategy retains at least a 25% chance. The site runs this single-step reinforcement learner locally.

`GET /api/learning` returns counts of exposures, rewarded exposures, positive rewards, community examples and selection probabilities by context. Aggregate votes reveal the preferences of participating writers. A change in those probabilities alone cannot establish better reviews.

The server stores vote categories and coarse writing statistics in `feedback.sqlite` under `COLD_OPEN_STATE_DIR` (default `.local`). A separate unchecked `shareExample` option permits only the chosen server-issued line to be persisted as a community example. The stored example records its technique, origin and consent version. Candidate text expires from the in-memory ticket. Duplicated, unsuitable or potentially sensitive wording is skipped. Shared openings can enter later review prompts on the same instance; the public film directory remains a catalog of source-linked videos. To retain learning across restarts or app updates, keep the same state directory. A multi-instance deployment would require shared persistent state.

The older `node scripts/evaluate-feedback.mjs` tool measures a separate offline preference estimator. It requires 80 training votes from earlier days and 30 evaluation votes from later days. Its predictions are offline. The production bandit updates after attributed votes. Run `node --test server/*.test.mjs` for the deterministic suite.

## Private learning statistics

The app disables the HTTP learning report by default. To enable it for an operator, set `HOOKLYZE_ADMIN_TOKEN` to a randomly generated server-side secret of at least 32 characters and restart the server. Send the value only in the Authorization bearer header. Keep it outside client code and URLs. A missing configuration returns 404. With the report enabled, missing or incorrect credentials return 401. Feedback collection works in both configurations.

## Product API

`POST /api/site` takes `{"url":"https://product.example"}` and returns `{url,title,productName,favicon,description,evidence}`. The reader resolves and pins a public IPv4 address on each hop, follows at most three redirects, reads up to 1.5 MB of HTML, and caches evidence for ten minutes. It skips scripts and navigation, and recognizes server-rendered sections the page explicitly reveals. Website icons use bounded, validated image data. The interface can also use a cached mark for the exact product domain. Without an available mark it displays the name alone. It uses no extraction-service key, account cookie or browser session. Pages that require JavaScript, authentication or a browser challenge can be described manually. This endpoint has a separate allowance of eight requests per client per ten minutes and 80 per UTC day.

`POST /api/review` accepts `{hook,product:{description,url,evidence},visualContext}`. The optional first-shot description accepts up to 500 characters. The hook is optional with a product. Descriptions accept up to 1,500 characters, hooks up to 500 and optional evidence up to six 360-character strings. A website URL alone is sufficient for a readable page. When a URL is provided, the server verifies its own cached or freshly fetched website evidence. A separate description represents facts supplied by the writer.

With a draft, the six scores assess that submitted line and `revision` contains the exact original or the accepted edit. The API returns `decision`, `decisionReason`, and any `contextConflict`. Without a draft, `reviewedHook` and `revision` are the same freshly composed line. `sourceFacts` lists the phrases used. Website claims are attributed product copy and have not been independently audited. Hook-only clients can continue sending `{hook}`.

The single-process server allows two in-flight requests, eight attempts per client in ten minutes and 80 attempts per UTC day. Provider failures after an attempt is reserved count toward the limits. This keeps provider retries bounded. The deployment target here is one local machine. A public deployment would need shared rate-limit storage and a trusted client-address strategy appropriate to its host.

For generation without a draft, if Groq rate-limits the request and the prepared local engine is already running, Hooklyze retries once locally. The result labels the model that completed it. A submitted hook whose independent check fails is preserved and reported as incomplete.
