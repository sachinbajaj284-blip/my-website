# NEET & CUET cutoff data — how to make the predictors go live

The NEET and CUET predictors (and their ₹199 "unlock full list" paywall) stay
dormant until real cutoff data is loaded. Until then the live tools show an
honest *"cutoffs aren't loaded yet"* notice and **no student is ever charged** —
the paywall only appears once real colleges have been computed.

Going live is one step: fill a CSV with **verified** official numbers and run the
build. Nothing here is estimated or scraped — these numbers must be transcribed
from official documents by someone who can check them.

## 1. Where to get the numbers

**NEET** (`data/neet/cutoffs.csv`)
- All India Quota (15%), deemed & central seats → **MCC** closing-rank PDFs,
  per round: <https://mcc.nic.in> → UG Medical Counselling → Result/Allotment.
- State quota (85%) → each **state counselling authority's** result lists.

**CUET-UG** (`data/cuet/cutoffs.csv`)
- University of Delhi → **CSAS** allocation / cutoff lists:
  <https://admission.uod.ac.in>.
- Other central/state universities → each university's own CUET admission lists.

## 2. Fill the CSV

Each file has a header row and commented (`#`) example rows showing the exact
format. Delete the examples, add one row per (college/university × course/
programme × quota × category × year). Column meanings are documented at the top
of each CSV. Record CUET scores on each programme's own scale.

## 3. Build & validate

```bash
npm run neet:cutoffs      # builds data/neet/manifest.json from the CSV
npm run cuet:cutoffs      # builds data/cuet/manifest.json from the CSV
npm run cutoffs:check     # validate both without writing
```

The build **refuses to write** if anything is off (unknown category/type/quota,
non-numeric or missing rank/score, duplicate rows, bad year) and prints the exact
line to fix. A clean run writes `manifest.json` — at which point the live
predictor answers real queries and the ₹199 unlock is active.

## 4. Deploy

Commit the generated `data/<exam>/manifest.json` and push. Refresh the numbers
the same way whenever a new counselling year is published — edit the CSV, re-run
the build, commit.

> Tip: start small. Even 30–50 well-known colleges with verified closing ranks
> make the tool genuinely useful; you can widen coverage over time. Partial data
> is fine — the tool only ever shows what's in the file, never a guess.
