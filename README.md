<p align="center">
  <img src="docs/banner.png" alt="Hooklyze" width="100%">
</p>

# Hooklyze

A second read on the first line of your launch film. Paste your hook and add a website or a short brief. Hooklyze scores the original, explains what works, and keeps your exact words when it can’t defend an edit.

**[Use Hooklyze](https://hooklyzer.fariz.tech/)** · Browse 1,110 launch openings by industry, pattern, and technique.

## Run locally

Use Node.js 24.22 or later.

```sh
npm ci
npm run build
npm start
```

Open [localhost:4177](http://127.0.0.1:4177). Set `GROQ_API_KEY` in your server environment to enable live reviews. Run `npm test` for the test suite.

## How it works

React serves the interface. A Cloudflare Worker runs the API, and a SQLite-backed Durable Object handles reference search, feedback, and request limits. Groq runs the review and independent editorial check. Voluntary votes adjust which examples the reviewer retrieves.

[Deployment](docs/deployment.md) · [Security](SECURITY.md)
