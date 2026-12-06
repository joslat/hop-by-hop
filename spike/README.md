# Measurements

Scripts that measured Relate 1.5.0 on the flights data, and their recorded output. The first five measured the
WebAssembly build before the page was designed; the later ones record the findings the README and REPRODUCE.md
quote, and the agent runs.

| Script | Question | Output |
|---|---|---|
| `01-load-and-shapes.mjs` | Does the data load quickly, and what do Relate's envelopes hold? | printed only |
| `02-paths-and-plans.mjs` | What does a path walk cost, and how does the way the question is written change it? | `results/02-paths-and-plans.txt` |
| `03-lighting-remedy-operators.mjs` | The lighting statement with a cap, a remedy, the spread of timings, the operators in ordinary plans | `results/03-lighting-remedy-operators.txt` |
| `04-open-questions.mjs` | The forms of the lighting statement, repeated lookups with and without an index, example candidates | `results/04-open-questions.txt` |
| `05-opening-example.mjs` | The opening example and the statement the page derives from it | `results/05-opening-example.txt` |

Run any of them with `node spike/<name>`. They need `docs/data/flights.json` and nothing else. `lib.mjs` starts
the engine and fills a store; `host.mjs` and `engine-worker.mjs` run statements on a worker thread with a time
limit, which is how the page hosts the engine.

The numbers are from one Windows laptop on 5 December 2026. They are measurements of those runs, not claims
about Relate in general.
