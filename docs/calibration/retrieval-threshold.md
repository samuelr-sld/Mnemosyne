# Retrieval threshold calibration (P1-BE-04)

Spec 8.1 starts the similarity threshold at 0.45 and says to tune it. This is the tuning run.

**Setup.** Quantized all-MiniLM-L6-v2 through the real `embedWorker` in headless Chrome (`channel: 'chrome'`), local
weights from `pnpm fetch:model`. Vault: 12 synthetic notes, one chunk each (`retrievalCalibration.fixture.ts`).
Questions: 20 labelled pairs, 14 answerable and 6 with no answer in the vault (3 of those on topics near a real note).
Reproduce with `pnpm fetch:model` then `pnpm test:browser retrieval.calibration --reporter=verbose`.

**Scoring.** For threshold t, an answerable question is right when its note is among the top 4 chunks scoring at least t.
An unanswerable question is right when nothing is returned.

## Scores (cosine, the dot product of L2-normalized vectors)

| Expected note | Score of that note | Top note, if different | Question |
| --- | --- | --- | --- |
| react-hooks | 0.447 | | How do I stop a React component from leaking subscriptions? |
| react-hooks | 0.309 | | Why does my effect read an old value of state? |
| postgres-migration | 0.499 | | When should I add the NOT NULL constraint during the database change? |
| postgres-migration | 0.397 | | When is the quiet window to run the migration? |
| docker-deploy | 0.427 | | What commands put the new container version live on the server? |
| thesis-notes | 0.480 | | Which sampling method did I use for the student survey? |
| recipe-adobo | 0.406 | | How long should the chicken simmer? |
| trip-plan | 0.254 | budget 0.303 | Where are we staying in the mountain city next month? |
| gym-plan | 0.522 | | What exercises are on Friday? |
| git-notes | 0.547 | | How can I safely force push after rebasing? |
| css-grid | 0.599 | | How do I center a div using grid? |
| meeting-notes | 0.435 | | What does the adviser want before the defense? |
| budget | 0.691 | | How much am I spending on rent and food each month? |
| study-habits | 0.665 | | How many hours of sleep before an exam? |
| none | (top 0.203, docker-deploy) | | How do I set up a Kubernetes cluster with autoscaling? |
| none | (top 0.135, meeting-notes) | | What is the recipe for chocolate pancakes? |
| none | (top 0.123, docker-deploy) | | How do I train a neural network on images? |
| none | (top 0.143, trip-plan) | | What is the capital of Australia? |
| none | (top 0.142, git-notes) | | How do I change a flat bicycle tire? |
| none | (top 0.036, thesis-notes) | | Who won the basketball finals last year? |

## Result

| Threshold | Correct of 20 |
| --- | --- |
| 0.10 | 15 |
| 0.20 | 19 |
| 0.21 to 0.25 | **20** |
| 0.40 | 17 |
| 0.45 (spec start) | 13 (7 of 14 answerable found, 6 of 6 unanswerable empty; counted by hand from the table) |
| 0.55 | 9 |

Every answerable question has its note in the top 4 from 0.21 up to 0.25, and no unanswerable question returns anything
until 0.203. The shipped value is the middle of that range, **0.23** (`RETRIEVAL_THRESHOLD`). The test fails if the
shipped value ever falls outside the best range.

## Limits

- 20 questions over 12 short notes is a small sample, and the gap is narrow: the weakest correct score is 0.254 and the
  strongest wrong one is 0.203. A larger vault has more chunks, so unrelated questions will see higher top scores.
- Notes are English, synthetic and one chunk each. Filipino text, long documents and multi-chunk notes are untested.
- Spec 8.1 says the threshold is "tuned on real notes". Re-run this on Sam's real vault before the demo, and raise the
  value if irrelevant chunks start appearing in Ask answers.
- Each score table is a measurement from this run, not a guarantee. The fixture questions were written by the same
  agent that picked the threshold, so the 20 of 20 is in-sample.

## Follow-up floor (P1-BE-08)

Ask is single-turn, so a follow-up such as "what does it say?" has no topic and scores near zero alone. `askLocal` retries once with the
previous question prepended, but only after an answer that had notes behind it, and only at `FOLLOWUP_THRESHOLD` = 0.5.

Measured with the real model against one note (a pasted CI/CD explainer), previous question "Have we come across CI/CD before?":

| Question | Alone | With previous question |
| --- | --- | --- |
| can you tell me what is inside that note? | 0.096 | 0.553 |
| What does it say? | 0.002 | 0.634 |
| Summarize it | -0.009 | 0.683 |
| Tell me more about that | 0.055 | 0.687 |
| What is the capital of Australia? (unrelated) | 0.011 | 0.404 |
| How do I change a flat bicycle tire? (unrelated) | -0.053 | 0.349 |

0.5 sits in the gap between 0.404 and 0.553. One note and six questions is a thin basis: the gap is real here but narrow, and a larger
vault or a note closer in topic to an unrelated question could close it. Re-check on the real vault before the demo (TODO(Sam)).
