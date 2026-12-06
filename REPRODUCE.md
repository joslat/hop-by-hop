# Reproduce and verify

The longer account behind [the README](README.md): where every file is, how to rebuild the data and the stores,
what was measured and how to repeat it, and which checks were run. Every marked number here and in the README is
compared with the stores, or with a recorded run, by `node tools/check-numbers.mjs`.

## Where everything lives

| Path | What |
|---|---|
| `demo/flights.rl` | the Relate store, one file of <!-- fact:store.megabytes -->8.8<!-- /fact --> MB |
| `demo/queries/` | the example queries on it, each with a comment that says what it returns, and `expected.json` |
| `demo/konigsberg.rl`, `demo/queries/konigsberg/` | the bridges of Königsberg, and their example queries |
| `demo/decisions.rl`, `demo/queries/decisions/` | the invented decision trace, and its example queries |
| `docs/data/flights.json` | the same graph as data for the page; its `meta` block counts what was kept and left out |
| `docs/data/flights.load.json` | the three fixed statements that fill a store from that data, in the browser and on the command line |
| `docs/` | the page: one HTML file, one stylesheet, plain ES modules in `docs/js/`, no build step |
| `docs/vendor/relate-wasm/` | Relate's WebAssembly package 1.5.0, vendored, so the page depends on no CDN |
| `data/` | the scripts that fetch the source and build the data file and the stores |
| `tools/`, `test/` | the checks, the pinned-binary download, the query runner, the static server |
| `spike/` | the measurement scripts and their recorded output in `spike/results/` |

## Rebuild the data and the stores

```sh
node data/fetch-openflights.mjs    # the two OpenFlights files at a pinned commit, hashes checked
node data/build-data.mjs           # docs/data/flights.json, the same bytes on every run
node data/build-store.mjs          # demo/flights.rl, counts read back and compared
node data/build-store.mjs --dataset konigsberg    # demo/konigsberg.rl, from docs/data/konigsberg.json
node tools/write-queries.mjs       # the example queries as files and their expected.json, from the page's examples
```

To use your own Relate 1.5.0 instead of the downloaded one, set `HOPBYHOP_RELATE` to its path in your shell.
`.env.example` lists the four optional variables. The page, the checks and the tools need no key and no paid
service; the agent experiments in `spike/` (07, 09, 12) call Claude Code, a paid model, and are not part of the
checks.

## What was measured on the flights graph

These are measurements of single statements on one laptop, not claims about Relate in general. The timings are
medians of five runs with the native binary, recorded in `spike/results/06-two-ways.json` by
`node spike/06-two-ways.mjs`. They move from run to run: a rerun on the same laptop gave ratios between about 70
and 100 for the first one.

- **The same pattern, two different questions, very different work.** "How many airports within three flights?"
  and "how many paths within three flights?" walk the same pattern. Counting the airports took
  <!-- fact:ways.airportsMs -->14.1<!-- /fact --> ms; counting the paths took
  <!-- fact:ways.pathsMs -->1,316<!-- /fact --> ms, about <!-- fact:ways.times -->93<!-- /fact --> times as long.
  The answers differ, because the questions do: <!-- fact:zrh.paths3 -->856,757<!-- /fact --> paths lead to only
  <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports (Zurich itself is one of them, reached out and back).
  Relate's plan says why the work differs. For the airports the `Expand` operator ran as a frontier sweep; for
  the paths it ran path by path, because a count of paths was asked for. The page shows these as `kernel.rung`
  and `frontier_decline`; the command line prints them as `[kernel frontier-nfa]`, and as
  `[kernel walker] [frontier-declined path-count]`. To repeat it:

  ```sh
  node tools/query.mjs --profile "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS n"
  node tools/query.mjs --profile "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS n"
  ```

  One recorded run of the second command is `spike/results/08-profile-on-the-command-line.json`.
- **The same answer, slower: binding the path to a variable.** Examples 3 and 4 return the same number.
  Example 4, which writes `MATCH p = …`, took <!-- fact:named.times -->5.9<!-- /fact --> times as long.
- **The index remedy changes the plan and, on this graph, not the time.** Apply on example 1 turns a scan of
  all airports into an index lookup. Five runs before and five after overlap. The page's verdict is computed
  from the ten timings, not written in advance.
- **In the WebAssembly build, notices come only with `PROFILE` and `EXPLAIN`.** A plain run of the same
  statement carried none there, which is why the page profiles every run. On the command line and over the MCP
  server a plain run carries them.
- **Found in Relate 1.5.0: a shortest path with a filter on each leg and no upper bound ends the process.**
  `SHORTEST 1 (…)-[r:ROUTE WHERE r.km < 6000]->+(…)` stopped the command line with "thread 'relate-query' has
  overflowed its stack" and no answer. With `{1,3}` in place of `+` it answered. Both statements and what came
  back are in `spike/results/06-two-ways.json`. The command and all it printed, on Windows:

  ```text
  > tools/bin/relate-windows-amd64.exe query -d demo/flights.rl --read-only --json --max-rows 0 "MATCH p = SHORTEST 1 (:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 6000]->+(:Airport {iata: 'LHR'}) RETURN [n IN nodes(p) | n.iata] AS via"
  thread 'relate-query' (57928) has overflowed its stack
  (exit code -1073741571; the number in brackets differs on each run)
  ```
 In the browser the same statement stops Relate's engine with
  "Maximum call stack size exceeded"; the page says so, starts the engine again and fills the store again, and
  the browser check covers that. It needs a filter on each hop inside the quantified pattern and no upper bound:
  written in the relationship or in a parenthesized group, `((a)-[r:ROUTE]->(b) WHERE r.km < 6000)+`, it
  overflows; without the filter the same search answers (Relate's execute time:
  <!-- fact:inline.noFilterMs -->3<!-- /fact --> ms); on the 20-node decision trace the inline form answers too. A
  `WHERE` after `SHORTEST 1` is no way round: Relate applies it after the shortest path is chosen, so it asks
  another question (Zurich to London with `WHERE length(p) > 1` returns no row). `ANY SHORTEST` overflows the
  same way. Filed with the Relate team ([the issue](https://github.com/relatedb/relate/issues/1340)), with a repro on a generated graph that
  needs no data. Recorded by `node spike/11-inline-predicate.mjs` in
  `spike/results/11-inline-predicate.json`.
- **Found in Relate 1.5.0: a predicate on each hop makes `SHORTEST 1` walk the paths.** With the same inline
  filter and a bound of `{1,3}`, Relate's profiled plan shows the walker running the pattern in
  <!-- fact:inline.expansions -->534,470<!-- /fact --> hop expansions (`frontier-declined full-enumeration`),
  <!-- fact:inline.boundedMs -->1,232<!-- /fact --> ms, for an answer of one flight (the same file). Without the filter the same search answers in a few
  milliseconds and the plan reports no hop expansions; both plans read `walker` and `full-enumeration`, so only the
  counter tells them apart. Filed with the Relate team ([the issue](https://github.com/relatedb/relate/issues/1341)).
- **Observed in Relate 1.5.0: the distinct-reach shape is fast only as ADR-0582 writes it.** `WHERE a <> b WITH
  DISTINCT a, b RETURN count(*)` after a three-flight `MATCH` runs on the frontier rung; the same question with
  the comparison after `DISTINCT` (`WITH DISTINCT a, b WHERE a <> b RETURN count(*)`) returns the same
  <!-- fact:adr.reached -->2,791<!-- /fact --> and runs on the walker (`frontier-declined full-enumeration`),
  <!-- fact:adr.ratio -->61.1<!-- /fact --> times as long by the medians of five alternating runs
  (`spike/results/13-a-statement-from-relate.json`). This may be by design: the ADR admits the comparison only in
  the `MATCH`'s `WHERE`. It is a reading of two plans, not a defect report.

## An agent, over Relate's MCP server

`.mcp.json` starts `relate serve -d demo/flights.rl --read-only --mcp stdio` through `tools/serve-mcp.mjs`.

- `node tools/check-mcp.mjs` asks the server as a client would: its two tools, a read, a refused write, and that
  the store file is unchanged afterwards.
- `node spike/07-agent-over-mcp.mjs` had a coding agent (Claude Code, run with no person) answer a question on
  the flights with only that server's tools. It read the schema and ran `read_cypher` three times. Its first
  statement returned the two numbers this page gives for examples 2 and 3; its final answer led with the same
  counts without Zurich itself, and gave both. Its tool calls and Relate's answers are in
  `spike/results/07-agent-over-mcp.json`. The statement it wrote is example 11 on the page.
- `node spike/09-agent-on-the-decision-trace.mjs` did the same on the decision trace (the second server in
  `.mcp.json`): which decisions does D9 rest on that have since been superseded? It walked `CITES` to any depth
  with a parameter, and answered with the two the page's third example finds
  (`spike/results/09-agent-on-the-decision-trace.json`). The trace is invented; the run shows an agent reading
  connected context through Relate, not that the context is real.
- `node spike/12-agent-with-and-without-why.mjs` asked the agent why example 4 is slow, and for a faster
  statement only if it answers the same question: three runs with Relate's MCP server alone (A), three with
  `tools/why.mjs` as well (B), alternately. Every statement an agent offered was run on the store three times and
  compared with the original's answer and median time, so the score is mechanical; the answers are kept beside
  it. Both conditions found the same-answer statement in every run, and none offered a different question. B
  was quicker and named Relate's reason from its plan; A found the fix by timing variants. A first batch of A
  runs, made the same day through a shell that passed the prompt differently, gave the same three-of-three; it
  was run again so that both conditions were started the same way.
- These are single runs, and none is part of the checks, because each costs a model call. The server is
  Relate's own and unchanged; the page is not involved.
- `node spike/10-mcp-and-the-plan.mjs` asked the server's read tool the slow count of paths (example 10). Its
  answer holds the rows, the times, the notices with their remedies, and a plan that is not profiled
  (`"profiled": false`, no actual rows, no `kernel.rung`, no `frontier_decline`). The same statement with
  `EXPLAIN` or `PROFILE` in front is refused (`unexpected token "EXPLAIN" EXPLAIN EXPLAIN …`): the tool adds its
  own `EXPLAIN`. So over MCP an agent sees `strategy: FrontierNfa` and the time, and not which rung ran or why
  the frontier declined. `node tools/why.mjs "<statement>" --store <file.rl>` prints the reason on the command line: Relate's
  plan, the page's reading of it, and the page's suggestion.

## What we needed from Relate and worked around

Offered as feedback, from building this in two days. Each is what we saw in 1.5.0, with where it is recorded.

- **No way to cancel a statement in the WebAssembly build.** The page runs Relate on a worker and replaces the
  worker when a time limit passes, then fills the store again (`docs/js/engine.js`).
- **In the WebAssembly build, notices only with `PROFILE` and `EXPLAIN`.** A plain run carries none there, so
  the page profiles every run.
- **A subquery's body is not in the plan.** A write inside `CALL { }` cannot be told from the plan, so the page
  does not run such a statement a second time to light it.
- **The MCP read tool's plan is not profiled, and it refuses `PROFILE`** (it adds its own `EXPLAIN`;
  `spike/results/10-mcp-and-the-plan.json`). An agent sees the notices and the time, and not which rung ran or
  why the frontier declined.
- **`strategy:` in a plan's details does not name what ran.** The rung that ran is in `kernel.rung`; the page
  adds a sentence to say so.
- **The two findings above,** filed: the stack overflow ([the issue](https://github.com/relatedb/relate/issues/1340)), and the walk a predicate on each hop
  causes ([the issue](https://github.com/relatedb/relate/issues/1341)).

## The checks, and what was run

```sh
npm test                           # unit tests of the modules that need no browser
node tools/check-numbers.mjs       # every marked number, and every example's answer, against the stores
node tools/check-mcp.mjs           # Relate's MCP server on the store, asked as a client would
npm install                        # once: puppeteer-core, the only dependency, for the next line
node test/check-browser.mjs        # opens the page in headless Chrome or Edge and checks what a visitor sees
```

On 6 December 2026, one Windows 11 laptop, Node 22.22, Relate 1.5.0, after the last change to the page (the three
steps, on one row at the width the film is recorded at). The last line each command printed:

```text
npm test                                  # tests 82, # pass 82, # fail 0
node tools/check-numbers.mjs              98 passed, 0 failed
node tools/check-mcp.mjs                  6 passed, 0 failed
node test/check-browser.mjs               141 passed, 0 failed    (headless Chrome 158, the page served locally)
node test/check-browser.mjs --url https://azuresamurai.blog/hop-by-hop/
                                          136 passed, 0 failed    (the live page as published before 416f08a;
                                                                   to be run again once it is published)
```

Microsoft Edge was not checked on this last state. Headless Edge 158.0.4370.61 exited with code 0 as soon as
it was started, handing off to a second process the check cannot reach ("Failed to launch the browser process:
Code: 0"); three tries gave the same. Earlier the same day, on the state before the last round of changes, the
browser check passed all 127 of its checks in that same Edge.

Also run that day: the scripts `spike/06` to `spike/13`; their output is in `spike/results/`. `spike/13` runs
the distinct-reach shape quoted in Relate's ADR-0582 (with a `MATCH` of ours) and the same question with the
comparison moved after `DISTINCT`, five runs of each, alternating, and one `PROFILE` of each.

On 5 December `.github/workflows/judge-path.yml` ran on GitHub's runners: the unit tests, the numbers check
and the MCP check on Windows, Ubuntu 24.04 and macOS, and the browser check on Ubuntu. Every job passed on its
second run. Its first run had failed one browser check: the check assumed the dark colour scheme, which the
runner's Chrome does not start in. The check was corrected; the page was not changed. The workflow runs only
when started by hand.

On 6 December it was run on commit `5c012ac`, and every job passed: the unit tests, the numbers
check and the MCP check on Windows, Ubuntu 24.04 and macOS, and the browser check in headless Chrome on Ubuntu
([the run on GitHub](https://github.com/joslat/hop-by-hop/actions/runs/47666365892)). The commit after it
changes only this file and one sentence of the README.

The first five scripts in `spike/` were run on 5 December; their output is in `spike/results/`.
