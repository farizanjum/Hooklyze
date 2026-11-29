# Corpus ratings

Each indexed film starts with publisher or directory transcript segments and a source link. `enrich_hooks.py` estimates six properties of the opening words. The 19 film studies edited individually retain their editorial scorecards. Reach, likes, publisher identity and launch date do not enter the scoring function.

## Reproduce a batch

Install the Python packages and the English NLTK part-of-speech model in the grading environment. The web server serves the results and needs neither Python nor a model download for catalog browsing.

```powershell
python -m pip install -r scripts/enrichment-requirements.txt
python -m nltk.downloader averaged_perceptron_tagger_eng
python scripts/audit_openings.py --rows path/to/source-rows --output path/to/private-source-audit.json
python scripts/enrich_hooks.py --input path/to/source-rows --output path/to/scored-catalog.json --scored-only
python -m unittest discover -s scripts -p test_enrich_hooks.py
```

The input can be a JSON array or a directory of individual JSON records. Each record uses the same identity, transcript, timecode and provenance fields as the film catalog. The function `enrich_entry(row)` returns a new dictionary, making it usable from a resumable export. `--scored-only` writes scoreable films and reports abstentions in its batch counts. The source records stay in intake.

## Reading the numbers

The local scorer tags actions, nouns and names, locates quantities and checks a documented set of English phrase cues. Each reason quotes a short piece of the opening. It evaluates up to the first 96 words within the selected opening beat.

| Dimension | What increases the estimate |
| --- | --- |
| Stranger clarity | A subject or role paired with an intelligible action. A greeting can identify the speaker while leaving the product unclear. |
| Stakes on screen | A stated cost, risk, commitment or gain. A quantity and an affected party in the same beat can strengthen it. |
| Claim specificity | A checkable quantity, named detail or action tied to a subject or object. |
| Curiosity gap | An explicit question, contrast, tease, unresolved problem or promised demonstration. |
| Pattern self-awareness | A recognizable move such as a question, admission or reveal, plus reinforcing language. This estimates visible pattern fit. Creative intent requires editorial judgment. |
| Payoff | A result, purpose, demonstration or answer the opening promises the viewer. |

The 1–5 scale describes how clearly the selected cues appear. A weak or absent cue can still work on screen through performance or editing. Group the automated estimates separately from the editor's ratings when comparing results.

On the 19 existing editorial openings, the wording estimator landed within one point of the editorial card on 74 of 114 dimension ratings. Mean absolute differences in rubric order were 0.63, 1.32, 0.79, 1.58, 0.79 and 1.74 points. It tended to score implied stakes, curiosity and payoff lower. This comparison uses a small selected sample. It describes the estimator’s limitations and does not measure audience response.

## Provenance and abstentions

`gradingMethod` identifies `editorial`, `local-rubric` or `unscored`. Automated output carries `scoringVersion: spoken-cues-1.0`, a source label, a limitation note, six scores and six reasons. The source's transcript attribution stays with the film. `scoringLanguage` records the language assessment when one was made.

The scorer abstains from unavailable speech, identified visual-first openings, caption-only text, isolated filler, and text outside its English rubric. The offline language classifier can abstain on short or mixed-language lines. Abstained records retain the source and a reason in intake. Their score is null.

The batch audit also withholds closing language presented as an opening, repeated transcript sentences, near-identical openings assigned to different companies, and a first cue spanning at least ten seconds with fewer than 0.7 words per second. These are reasons to compare the time-zero audio with the published transcript. They do not establish that a film is silent. The audit records same-company trailer/episode pairs for review. Pass a primary-audio hold manifest with `--exclusions`. An explicit `independentAudioConfirmed` flag accepts a previously suspect cue only after checking the opening and its timing against the publisher's actual audio.
