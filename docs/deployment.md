# Deployment and security

## Architecture

- A Cloudflare Worker serves the frontend assets and handles review, website preview, and feedback requests.
- A SQLite-backed Durable Object searches the 1,110-film index and stores feedback and request counters. The build generates the archive seed and gallery files from the checked-in editorial sources. A new seed refreshes the film tables while retaining feedback.
- A Cloudflare Pages relay terminates HTTPS for the custom hostname. Its private service binding forwards requests to the Worker. See the [domain runbook](domain.md).
- Groq hosts the editorial models. Cloudflare startup credits apply to eligible Cloudflare usage. Groq usage is billed separately by Groq.

## Release workflow

Pull requests and main-branch pushes run the Git secret scan, npm audit, Node tests, and Cloudflare runtime tests. With CLOUDFLARE_DEPLOY_ENABLED set to true, a successful main-branch build deploys to the production environment and smoke-tests the live site. The deployment job uses the repository variable CLOUDFLARE_ACCOUNT_ID and secret CLOUDFLARE_API_TOKEN. The deployment token is scoped to the production Worker. Keep GROQ_API_KEY in the Cloudflare Worker's secret store.

Generate a local release with `npm run build:cloud` and run `npm run test:cloud` to check it. Use `npm exec -- cf deploy --prebuilt` with the authenticated Cloudflare account to publish the bundle.

## Public and restricted routes

- The gallery and model availability are public. Gallery files contain the film notes and public attribution.
- The review and website endpoints accept size-limited JSON, enforce origin restrictions, and use persistent budgets for provider calls. The website reader validates public HTTP addresses and checks each redirect. The Worker uses Cloudflare's public-only outbound Fetch compatibility flag.
- The learning endpoint is disabled by default. Supplying an admin secret of at least 32 characters enables bearer-authenticated aggregate statistics. The production environment leaves this route disabled.
- Feedback requires an expiring, single-use review receipt. Candidate wording in receipts is encrypted and remains in the browser. SQLite stores vote features and eligibility data. A contributed line is saved only with explicit sharing consent.
- App environment files, local votes, SQLite copies, generated builds, and research workspaces are excluded from the repo. Publisher assets and launch media rights remain with their respective owners. The archive uses attributed excerpts, stills, marks, and publisher-hosted videos. Dataset rights metadata records where republication permission is unconfirmed.
