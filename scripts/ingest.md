# Film intake

`data/hooks.json` contains the 23 seed films with close readings. The larger sourced collection lives in `data/catalog.json`; completed AI transcript reviews live in `data/catalog-reviews.json`. `data/source-index.json` inventories candidate pages, including entries that may lack a film or duplicate another source. Queue counts describe the observed discovery and intake run.

## Run a batch

Use Python with `requests` and `beautifulsoup4`, put FFmpeg and ffprobe on PATH, and set `GROQ_API_KEY` in the process environment. The default transcription script comes from the installed `groq-transcription` skill. Pass `--skill PATH` if it lives elsewhere.

From the app directory, choose one private scratch directory for the queue, then run:

```powershell
python scripts/ingest.py discover --workspace work/intake
python scripts/ingest.py resolve --workspace work/intake --limit 12
python scripts/ingest.py transcribe --workspace work/intake --limit 4 --audio-seconds 480
python scripts/ingest.py status --workspace work/intake
```

Discovery reads the Atomik Growth, Shown Media, Social Capital and LaunchTape indexes. LaunchTape's public sitemap supplements its Discover grid. Resolution visits each entry and groups sightings by original X or LinkedIn post ID. Transcription reads the publisher's media renditions, fetches a film into temporary storage, runs the skill on the whole recording, and writes timestamped results under `review/POST_ID/`. Scratch videos from that command are discarded after transcription. Keep this workspace outside a public web root.

Rerun resolution or transcription against the same SQLite file to continue. Failed requests retain their place. The audio budget applies per invocation. Check the actual allowance for the Groq organization before starting multiple batches. A rate-limited batch stops with the remaining items queued. Run one worker per workspace.

## Review an opening

Read the skill’s `uncertainties.md`. Compare the first segments in `review.json` with the source recording, the opening titles and any directory transcript. During seed review both the directory and Whisper heard “anyway” in the Wispr Flow film. The embedded caption says “anywhere.” Another candidate had music through its opening. Leave a candidate in the queue when its spoken line is unclear.

Before adding a row, check that the source post and clip match. Check the media ID when different posts carry the same film. Keep the complete opening through its first narrative turn. Record its playback boundaries and consecutive transcript segments. Enter six editorial scores and reasons, including the payoff. Record the date and source of a view snapshot when one exists. LinkedIn likes measure engagement and do not fill the views field.

Keep producer credit specific to the cut. Source films stream from their publishers. The private preview uses local WebP frames for its gallery and retains the original poster URL. The rights field records outstanding permission for public reuse. LinkedIn entries also retain the publisher embed URL so the app can fall back if a signed media rendition expires.

## Refresh the source inventory

```powershell
python scripts/ingest.py discover --workspace work/intake --export-index data/source-index.json
```

If a publisher removes a film, the original post remains the source of record. Review or retire that entry before the next release.

## Rebuild the larger catalog

`data/catalog.json` is the source-backed collection. Each record includes a distinct source post and native media ID, the public directory URL, its film URL, and the date the importer checked the MP4 signature. The launch-directory importer reads the details delivered with each public page. The LaunchTape importer follows the public publisher embed, reads the MP4 track and duration, and checks for timestamped captions. Both checkpoint successful records as they proceed. The film files stay with the original publisher.

From the app directory, in a Python environment with the libraries below:

```powershell
python -m pip install requests beautifulsoup4 Pillow -r scripts/enrichment-requirements.txt
python -m nltk.downloader averaged_perceptron_tagger_eng
python scripts/import_directory.py --workspace work/intake/catalog --target 1500
python scripts/import_launchtape.py --workspace work/intake/catalog
python scripts/export_catalog.py --workspace work/intake/catalog --source-database work/intake/queue.sqlite3 --minimum 1000
python scripts/prepare_posters.py data/catalog.json --apply
```

The export command applies the local text rubric to the available opening, keeps six scores and six reasons, and excludes records that lack enough intelligible English speech. It also filters duplicate source posts and media assets and checks for likely reuploads with the same company, runtime and opening. It replaces the shipped catalog only when the minimum number of new scored records is reached. If the publisher indexes change, raise the acquisition target and resume in the same workspace.

The 23 seed openings in `hooks.json` have full-film Groq transcription and editorial notes. The larger collection uses captions published with each source or separately documented transcript recovery. Its `openingStatus`, `transcriptSource`, `gradingMethod` and `scoreSource` fields preserve that distinction. Published caption boundaries can group multiple sentences and occasionally mishear product names. Keep the source player and timestamps available when reviewing a line.

An optional `recovery/SLUG.json` in the acquisition workspace may supply corrected spoken text, timestamped opening segments and transcript provenance. The export reads those fields before grading. `scripts/source-review-exclusions.json` records films held after source-audio checks. Add further review findings to `exclusions.json` in the acquisition workspace, keyed by catalog ID. The remaining records stay in `rows/` and `issues/` for later review.

## Review the catalog transcripts

From the app directory, point the cache at a private folder outside the public app. Reuse the same folder after an interrupted run.

```powershell
python scripts/review-catalog.py --cache "../private-review-cache"
node scripts/refresh-references.mjs
```

The transcript pass checks each result against the archived source line and technique taxonomy before publishing the completed `data/catalog-reviews.json` file. Refresh the SQLite index after publication, then restart the app and check the reviewed total in the gallery. The seed close readings keep their original provenance.

Set `GROQ_API_KEY` for the hosted readers. An OpenAI-compatible model running on the same machine can also read openings with `--local-base http://127.0.0.1:4296/v1 --local-model MODEL_ID`. Each review stores the reader identifier. An already published, source-matched catalog can be verified offline. Changed opening text requires a new reading.

## Archive company marks

Publishing to the default catalog path runs `python scripts/refresh-company-marks.py`. Install requests and Pillow for that step. Optional CairoSVG support handles publisher-supplied SVG icons. Build the frontend after publication so the updated mark index and local WebPs reach the gallery.

The refresh reuses one image per domain, checks DuckDuckGo and Google favicon caches, then checks the public product site. Missing domains are retried on the next refresh after seven days. A reviewed brand-account mark in `data/reviewed-brand-accounts.json` may be used when the company name and source-post account both match. Review the actual image before adding an entry, since many launch posts are made by founders using personal headshots. Missing or failed marks render as the company name alone. For a rebrand, replace or remove the old local asset before refreshing.
