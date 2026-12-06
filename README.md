<p align="center">
  <img src="docs/img/banner.png" alt="The Hop by Hop mark, three hops between four dots with a rabbit leaping over them, over a faded world map of flights lit hop by hop from Zurich. Hop by Hop: see what your path query actually did.">
</p>

# Hop by Hop

**See what your path query actually did.**

**Open it: <https://azuresamurai.blog/hop-by-hop/>.** Relate runs in your browser tab; nothing to install, no
key, no server of ours. The first example runs by itself. [For judges](#for-judges): what to look at, and how long
it takes.

<!-- The film: once it is uploaded, add "[The film](its address)." after the sentence above. -->

You have just written a path query on [Relate](https://github.com/relatedb/relate). You waited, you got a
number, and you do not know whether the number or the wait is right. Ask where three flights from Zurich can
take you, and count: `count(*)` returns <!-- fact:zrh.paths3 -->856,757<!-- /fact -->. Those are paths; they
reach <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports, Zurich included.

Hop by Hop runs your query on Relate and takes you through it in three hops:

1. **See it.** The paths its pattern matches light on the graph, one hop at a time.
2. **Know why.** Relate's own plan, timings and notices, with the page's reading of the plan in words.
3. **Try a fix, and measure it.** Apply one of Relate's remedies, or run one of the page's suggestions beside your
   query; the page times both and says when a suggestion asks a different question. It never changes your query
   by itself.

For a developer who writes path queries on Relate, or whose agent writes them.

<table>
  <tr>
    <td width="60%"><img src="docs/img/two-questions.png" alt="Two runs side by side: a count of paths that Relate's walker took seconds over, and a count of the airports those paths reach that its frontier rung answered in milliseconds, with the elapsed times as bars on one scale"></td>
    <td width="40%"><img src="docs/img/hops.png" alt="The world map of the flights graph with the paths of the first example lit from Zurich, coloured by hop, and the legend of the hop colours under it"></td>
  </tr>
  <tr>
    <td>Three flights from Zurich: a slow count of <!-- fact:zrh.paths3 -->856,757<!-- /fact --> paths, and the page's suggestion run beside it, the <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports they reach. Two different questions, and the page says so. One run each, in a browser tab (Relate's WebAssembly build).</td>
    <td>The first example, as it opens: the fewest flights from Zurich to every airport it reaches, coloured by hop (hops 5 and later share one colour).</td>
  </tr>
</table>

## Contents

- [Try it now](#try-it-now): the three hops on the live page, then other graphs
- [One statement we did not write](#one-statement-we-did-not-write): a shape from Relate's own design record,
  measured two ways
- [What you get from it](#what-you-get-from-it)
- [For judges](#for-judges): what to look at for each criterion, and how long it takes
- [Three ways in](#three-ways-in): the browser, the command line, an agent over MCP
- [Use case](#use-case) · [How it uses Relate](#how-it-uses-relate) · [Setup and run](#setup-and-run) ·
  [Where the data lives](#where-the-data-lives)
- [What the examples show](#what-the-examples-show-on-the-flights-graph) ·
  [The seven bridges of Königsberg](#the-seven-bridges-of-königsberg) ·
  [What was measured](#what-was-measured-in-short) · [What works and what does not](#what-works-and-what-does-not)
- [Data, licences and credits](#data-licences-and-credits) · [How this was made](#how-this-was-made)
- [REPRODUCE.md](REPRODUCE.md): every check, the command that runs it, and what it printed

## Try it now

On the live page, with nothing to install (checked in headless Chrome; Firefox, Safari and phones not tried). The
first three steps are the three hops, on one slow query:

1. **See it.** Open [a slow count of paths](https://azuresamurai.blog/hop-by-hop/#d=flights&e=10) (example 10):
   three flights from Zurich, counting the paths. The store fills in a few seconds, the count takes several
   seconds in the tab, and then the paths light hop by hop.
2. **Know why.** Read the line under the map and the plan card: Relate's walker followed every path, and the plan
   says why the faster rung declined (`path-count`).
3. **Try a fix, and measure it.** Press **Run it as B** on the page's suggestion: the airports those paths reach,
   a different question, side by side with yours, each with its time. Then press example 1 and **Apply** on
   Relate's notice "Missing index": the page runs the query five times, adds the index, runs it five times again,
   and says what changed.

Then other graphs:

4. **[An invented decision trace](https://azuresamurai.blog/hop-by-hop/#d=decisions&e=4)**, a small graph of context for agents: the work that
   followed a decision later replaced.
5. **[The bridges of Königsberg](https://azuresamurai.blog/hop-by-hop/#d=konigsberg&e=2)**: a walk over all seven bridges. Relate finds none,
   because a path never uses the same relationship twice.
6. **Your own graph.** In the data-set picker, choose "Your own graph (paste a script)", press **Use a sample**,
   then **Load it**. Change the Cypher in the statement box and press **Run**.

Every run is kept under Runs; pin any two as A and B to compare them. The address carries the question on
screen, so you can copy it to share it (a statement or script too long for a link is said so).

## One statement we did not write

Relate's design record
[ADR-0582](https://github.com/relatedb/relate/blob/main/docs/adr/0582-frontier-boundary-pair-and-decline-reason.md)
quotes "the common distinct-reach statements": `WHERE a <> b WITH DISTINCT a, b RETURN count(*)`. With a `MATCH`
of ours for three flights from Zurich, Relate 1.5.0 runs that shape on the frontier rung in
<!-- fact:adr.fastMs -->20.4<!-- /fact --> ms. Move the comparison after `DISTINCT` and the answer is the same,
<!-- fact:adr.reached -->2,791<!-- /fact --> airports (`a <> b` leaves out Zurich itself), but the frontier declines
(`full-enumeration`) and the walker takes <!-- fact:adr.slowMs -->1,246.3<!-- /fact --> ms,
<!-- fact:adr.ratio -->61.1<!-- /fact --> times as long (medians of five alternating runs, native binary;
`spike/results/13-a-statement-from-relate.json`). Nothing in the two statements' text says which one is slow;
Relate's plan does, and `tools/why.mjs` prints it. The page has no suggestion for this case.

## What you get from it

- **Why it was slow.** Relate's plan names the rung that ran the pattern (`kernel.rung`) and why the faster one
  declined (`frontier_decline`). The page puts that in one sentence, marked as its own reading of the plan.
- **What to change.** Relate's own remedies, and three suggestions of the page's own, each run beside your
  statement: drop a path name you only counted (the same question), bound a pattern Relate says is unbounded,
  or count the places instead of the paths (a different question, and the page says so).
- **Two questions, measured.** On the flights graph, three flights from Zurich: <!-- fact:zrh.paths3 -->856,757<!-- /fact -->
  paths lead to only <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports, Zurich included. A row count hides
  which one you asked; the paths show it. Counting each takes very different work:

  | Execute time, by Relate's own timer | Count the paths | Count the airports |
  |---|---|---|
  | Native binary, median of five runs (`spike/results/06-two-ways.json`) | <!-- fact:top.pathsMs -->1,316<!-- /fact --> ms | <!-- fact:top.airportsMs -->14.1<!-- /fact --> ms |
  | Native binary, one profiled run (`spike/results/08-profile-on-the-command-line.json`) | <!-- fact:cli.pathsMs -->1,483<!-- /fact --> ms | |
  | Browser tab, one run | several seconds; the film shows the time of its own run | |

- **A statement we did not write:** see [above](#one-statement-we-did-not-write).

It works on three bundled graphs and on **your own**: paste a script of Cypher statements and it is built in the
tab. For a store you already have, `node tools/store-to-script.mjs your.rl` writes it out as such a script, and
`node tools/why.mjs "<statement>" --store your.rl` explains a statement on it from the command line: Relate's
plan, the page's reading of it, and the page's suggestions.

**Or run it yourself** (needs Node 22 or later, and nothing else):

```sh
git clone https://github.com/joslat/hop-by-hop
cd hop-by-hop
node tools/serve.mjs
```

Then open <http://127.0.0.1:8080/>. It is the same page, served from your machine.

![The page after the first example, as a laptop shows it: the examples, the map with seven hops lit from Zurich, coloured by hop, and Relate's timings beside it](docs/img/opening-example.png)

## For judges

| What is scored | Do this | Time |
|---|---|---|
| Relate and connected context | [Open the page](https://azuresamurai.blog/hop-by-hop/): example 1 runs by itself. The fields in the Timings, Plan and Notices panels are Relate's `PROFILE` output; the sentences marked as the page's reading are ours. Then [the invented decision trace: what D9 rests on, at any depth](https://azuresamurai.blog/hop-by-hop/#d=decisions&e=2). The same graphs are `.rl` files for the command line and an agent | 2 minutes |
| Functionality and completeness | [Example 10](https://azuresamurai.blog/hop-by-hop/#d=flights&e=10), in the three hops: wait for it and watch the paths light (see it), read the line under the map and the plan card (know why), press **Run it as B** (try a fix, and measure it). Then the checklist below | 4 minutes |
| Usefulness | Example 10 and its **Run it as B**: the paths and the airports side by side, and Relate's plan saying why the work differs | 1 minute |
| Documentation and reproducibility | This file, then [REPRODUCE.md](REPRODUCE.md). `node tools/check-numbers.mjs` compares every marked number with the stores, or with the recorded run for a timing | 2 minutes |
| Creativity | The matched paths, lit hop by hop and drawn only from the data. Then [the seven bridges of Königsberg](https://azuresamurai.blog/hop-by-hop/#d=konigsberg&e=2): Relate finds no walk over all seven | 1 minute |

The functionality checklist, on the live page:

1. On example 1, press **Apply** on Relate's notice "Missing index": five runs, the index, five runs, and the
   page's verdict.
2. Press [example 4](https://azuresamurai.blog/hop-by-hop/#d=flights&e=4): two suggestions; **Run it as B** on the
   first keeps the answer.
3. Press an airport on the map: the page asks from it, with the airport as `$from`.
4. In the data-set picker, choose "Your own graph (paste a script)", **Use a sample**, **Load it**.
5. To see a run stopped: set "Stop a run after" to 1 second and run example 10.

## Three ways in

1. **The browser.** The page above: Relate's WebAssembly build runs in the tab. Pick an example, press a node on
   the map, change the Cypher, or load your own graph.
2. **The command line**, on the same graphs as files. Once: `node tools/get-relate.mjs` downloads the pinned
   Relate 1.5.0 binary and checks its hash. Then, in PowerShell, cmd or bash:

   ```sh
   node tools/query.mjs demo/queries/01-flights-from-zurich.cypher
   node tools/query.mjs demo/queries/10-three-flights-counting-the-paths.cypher --profile
   ```

   The script prints the `relate query … --read-only …` command it runs, ready to paste. With `--profile` it
   prints Relate's own plan table, times and notices.
3. **An agent**, over Relate's own MCP server on the flights file or on the decision trace, read-only. In short:
   told that example 4 is slow and asked why, a coding agent found the same-answer fix
   <!-- fact:why.aFound -->3<!-- /fact --> of <!-- fact:why.aRuns -->3<!-- /fact --> times with Relate's MCP server
   alone and <!-- fact:why.bFound -->3<!-- /fact --> of <!-- fact:why.bRuns -->3<!-- /fact --> with `tools/why.mjs`
   as well; with `why.mjs`, <!-- fact:why.bNamed -->3<!-- /fact --> of its answers named what Relate's plan
   reports, instead of <!-- fact:why.aNamed -->1<!-- /fact -->, and its median run took
   <!-- fact:why.bSeconds -->26<!-- /fact --> s instead of <!-- fact:why.aSeconds -->59<!-- /fact --> s. One task,
   three runs each.

   After `node tools/get-relate.mjs`, a coding agent that reads the repository's `.mcp.json` gets Relate's two
   tools, `read_cypher` and `get_schema`. It is Relate's stock server: the page is not involved. Three experiments
   with a coding agent, run with no person at the keys, are recorded in `spike/results/`:
   - On the flights, its first statement returned this page's numbers,
     <!-- fact:zrh.within2 -->1,555<!-- /fact --> airports and <!-- fact:zrh.paths2 -->11,880<!-- /fact -->
     paths. Its final answer led with <!-- fact:agent.airports -->1,554<!-- /fact --> and
     <!-- fact:agent.paths -->11,744<!-- /fact -->, leaving out Zurich itself, and gave both.
   - On the decision trace, it found the two precedents of decision D9 that were later replaced, each with the
     chain that leads to it.
   - Told that example 4 is slow and asked why, and for a faster statement only if it answers the same question,
     the agent found one (drop the path name it only counted) in every run, as counted above. None offered a
     different question in its place. Either way it timed the statements it tried: without `why.mjs` it timed
     variants until one was faster; with it, it ran `why.mjs` on the original and on its candidate, a few times
     each, with fewer tool calls. An answer counts as naming what Relate's plan reports when its explanation names
     the walker, `path-count`, the frontier, enumeration or every path (a regular expression;
     `spike/results/12-agent-with-and-without-why.json` has every answer and every offered statement).

   Relate's read tool gives an agent the rows, the times, the notices with their remedies, and a plan; but the
   plan is not profiled (`"profiled": false`, no actual rows), and a statement that starts with `EXPLAIN` or
   `PROFILE` is refused, because the tool puts its own `EXPLAIN` in front of every statement
   (`spike/results/10-mcp-and-the-plan.json`). So over MCP an agent sees `strategy: FrontierNfa` and a slow time,
   and not that the walker ran or why the frontier declined. For that, an agent with a shell can run
   `node tools/why.mjs "<statement>"`.

## Use case

**Who.** A developer who writes quantified path patterns on Relate, and a developer whose agent writes them.

**The problem.** A path query returns rows, or nothing, or takes long, and you cannot see what it did: how far
it walked, which hop multiplied the rows, which strategy the engine chose. Relate reports all of this, as JSON
in the result of `PROFILE`. Few people read JSON plans.

Every slow statement on the page is one we wrote to show the pitfall; none is taken from a user's report. The
one statement we did not write, the shape from Relate's ADR-0582 above, is fast on Relate 1.5.0; the same
question written another way is not.

**What the page does about it.**

- **See it: the run.** The matched paths light on the graph one hop at a time, coloured by hop. A table beside
  the map says the same in numbers, and one line says how Relate ran the pattern.
- **Know why: Relate's report.** One card per plan operator with estimated and actual rows and its time; which
  of Relate's strategies ran the pattern and why it declined the faster one (the plan fields `kernel.rung` and
  `frontier_decline`), with a sentence that is marked as the page's reading and links the Relate decision record
  it is read from. The parse, plan and execute times. Relate's notices: its warnings about a query, each with
  what Relate calls a remedy, which is either advice in words or a statement the page can apply.
- **Try a fix, and measure it: two runs side by side.** Every run of a visit is kept. Put two next to each
  other and what differs is marked. Applying a remedy runs the statement five times before and five times after, and the page's verdict is
  computed from the ten timings.

Relate's own website has a playground with an editor and results as a graph, a table or JSON. This page does
not replace it. It adds the run on the graph, the plan beside it, and the comparison.

## How it uses Relate

![How it is built: the page and Relate's WebAssembly build in a browser tab; the same graphs as Relate files for the command line and an agent](docs/img/architecture.png)

- **Mode.** In memory in the browser (Relate's WebAssembly build, on a worker), and the same graphs as single
  `.rl` files in the repository.
- **Why these modes.** In memory in a tab means a reader needs nothing installed. The file lets anyone inspect
  the store, repeat every number here with the command line, and point an agent at it.
- **What the graphs model.**
  - *Flights:* airports and the direct routes between them, from OpenFlights:
    <!-- fact:airports -->7,698<!-- /fact --> airports and <!-- fact:routes -->36,906<!-- /fact --> routes;
    <!-- fact:airports.withRoute -->3,214<!-- /fact --> of the airports have a route. The routes are
    OpenFlights' record as of June 2014, not today's flights.
  - *A decision trace:* <!-- fact:decisions.nodes -->20<!-- /fact --> nodes and
    <!-- fact:decisions.relationships -->38<!-- /fact --> relationships, invented for this page. Decisions, the
    precedents they cite, what superseded what, which agent proposed and which role approved each, and the tasks
    that followed them. No person is in it. It stands for the connected context an agent works from: no agent
    wrote it, and one recorded run shows an agent reading it (under "Three ways in").
  - *The seven bridges of Königsberg:* <!-- fact:bridges.lands -->4<!-- /fact --> land masses and
    <!-- fact:bridges.bridges -->7<!-- /fact --> bridges.
  - *Your own:* whatever your script builds.
- **Where the relationships matter.** Every example is a walk. On the decision trace, D9 cites
  <!-- fact:decisions.direct -->2<!-- /fact --> decisions directly; followed as far back as it goes, `CITES`
  leads to <!-- fact:decisions.d9 -->8<!-- /fact -->, the furthest four steps away. "Which of D9's precedents
  were later replaced?" finds <!-- fact:decisions.since -->2<!-- /fact -->, both three steps back, where a
  look at the direct citations would miss them. The length of the walk is not known when the question is asked.

### What is used

- **Relate 1.5.0 capabilities:** quantified path patterns such as `-[:ROUTE]->{1,3}` and `-[:CITES]->+`;
  `ANY SHORTEST`, `ALL SHORTEST` and `SHORTEST 1`; query parameters; `PROFILE` and `EXPLAIN`; notices with
  remedies; the plan's account of how a pattern was run; `SHOW INDEXES`, `CREATE INDEX` and `DROP INDEX`; the
  WebAssembly package; the command line; the MCP server; a store in one `.rl` file.
- **Third-party tools and data:** Node 22 for the scripts and the local static server. `puppeteer-core` with an
  installed Chrome or Edge, for the browser check, the pictures and the video only. GitHub Actions for the
  checks on three operating systems. OpenFlights for the flights. Nothing else: the page itself has no
  dependency and no build step.
- **AI tools:** see [How this was made](#how-this-was-made).

## Setup and run

Needs Node 22 or later. The page needs nothing else. The command line and the agent need the Relate 1.5.0 binary.

```sh
node tools/serve.mjs               # serves docs/ at http://127.0.0.1:8080/ until you stop it
```

In a second terminal:

```sh
node tools/get-relate.mjs          # once: the pinned Relate 1.5.0 binary into tools/bin, SHA-256 checked
node tools/query.mjs demo/queries/01-flights-from-zurich.cypher
node tools/query.mjs demo/queries/decisions/02-what-d9-rests-on.cypher --store demo/decisions.rl
node tools/query.mjs "MATCH (a:Airport) RETURN count(a) AS airports"
node tools/why.mjs demo/queries/10-three-flights-counting-the-paths.cypher     # why was it slow, and what to change
node tools/store-to-script.mjs demo/konigsberg.rl --out mine.cypher            # a store, as a script for the page
```

The checks, the rebuild of the data and the stores, and what was run are in [REPRODUCE.md](REPRODUCE.md). The page,
the checks and the tools need no key and no paid service. The three agent experiments in `spike/` ran Claude
Code, a coding agent that calls a paid model; they are not part of the checks.

## Where the data lives

| Path | What |
|---|---|
| `demo/flights.rl`, `demo/decisions.rl`, `demo/konigsberg.rl` | the three Relate stores, one file each |
| `demo/queries/` | every example as a query file, with a comment that says what it returns, and `expected.json` |
| `docs/` | the page: one HTML file, one stylesheet, plain ES modules, Relate's WebAssembly package, the data |
| `tools/`, `test/`, `data/`, `spike/` | the checks and tools, the data build, the measurements and their recorded output |

The full table is in [REPRODUCE.md](REPRODUCE.md).

## What the examples show on the flights graph

Each number is a query on `demo/flights.rl`; the query files are in `demo/queries/`.

| # | Question | Answer on the store |
|---|---|---|
| 1 | Fewest flights from Zurich to every airport it can reach | <!-- fact:zrh.reachable -->3,166<!-- /fact --> airports (the table below) |
| 2 | How many airports are within two flights of Zurich? | <!-- fact:zrh.within2 -->1,555<!-- /fact --> |
| 3, 4 | The same walk, counting its paths | <!-- fact:zrh.paths2 -->11,880<!-- /fact --> paths |
| 5 | Within three flights | <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports |
| 6 | Every way to Sydney with the fewest flights | <!-- fact:zrh.sydney -->12<!-- /fact --> ways |
| 7 | Example 1 from Goroka, a small airport | <!-- fact:gka.hops -->9<!-- /fact --> hops to reach everything |
| 8 | Within three flights of Zurich, no leg over 800 km | <!-- fact:zrh.shortLegs -->337<!-- /fact --> airports |
| 9 | Round trips of exactly three flights from Zurich | <!-- fact:zrh.roundTrips -->5,234<!-- /fact --> |
| 10 | Within three flights, counting the paths (slow) | <!-- fact:zrh.paths3 -->856,757<!-- /fact --> paths |

Example 1, hop by hop:

| Flights | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Airports | <!-- fact:zrh.flights1 -->137<!-- /fact --> | <!-- fact:zrh.flights2 -->1,418<!-- /fact --> | <!-- fact:zrh.flights3 -->1,237<!-- /fact --> | <!-- fact:zrh.flights4 -->300<!-- /fact --> | <!-- fact:zrh.flights5 -->56<!-- /fact --> | <!-- fact:zrh.flights6 -->16<!-- /fact --> | <!-- fact:zrh.flights7 -->2<!-- /fact --> |

One of the airports at two flights is Zurich itself, out and back; the counts above include it. So
the hop table's column "reached for the first time" shows <!-- fact:zrh.firstAt2 -->1,417<!-- /fact --> at hop 2.

### The seven bridges of Königsberg

![The four land masses of Königsberg and the seven bridges, drawn by the page as a diagram, after asking for a walk over all seven: nothing lights, and the page's note says why](docs/img/konigsberg.png)

A rule of Cypher, small enough to watch: a path never uses the same relationship twice, which is exactly "cross
each bridge only once".

- Paths over six bridges, each only once: <!-- fact:bridges.six -->256<!-- /fact -->. That is
  <!-- fact:bridges.trails -->128<!-- /fact --> trails, each matched from both of its ends.
- Over all seven: <!-- fact:bridges.seven -->0<!-- /fact -->. Relate finds none by trying; Euler proved in the
  1730s that there is none.
- His reason: such a trail can have at most two land masses with an odd number of bridges. Here all
  <!-- fact:bridges.oddLands -->4<!-- /fact --> have an odd number; the Kneiphof has
  <!-- fact:bridges.kneiphof -->5<!-- /fact -->.

The data was written by hand from the historical record (the source is named in `docs/data/konigsberg.json`);
the drawing is a diagram, not a map.

## What was measured, in short

Single statements on one laptop, not claims about Relate in general. The commands, the recorded runs and the
detail are in [REPRODUCE.md](REPRODUCE.md).

- **Counting paths costs far more than counting what they reach,** and Relate's plan says why (above).
- **Binding a path to a variable is slower even when the answer is the same:** examples 3 and 4.
- **The index remedy changed the plan and, on this graph, not the time.** The page says so, because its verdict
  is computed from the timings.
- **Found in Relate 1.5.0, and filed:** a shortest path with a filter on each leg and no upper bound overflows the
  stack, on the command line and in WebAssembly ([the issue on Relate](https://github.com/relatedb/relate/issues/1340)); with a bound, the same filter
  makes the search walk the paths, <!-- fact:inline.expansions -->534,470<!-- /fact --> hop expansions for a one-flight answer
  ([the issue on Relate](https://github.com/relatedb/relate/issues/1341)). The page recovers from the first and says what happened.

## What works and what does not

**Works**, each covered by the browser check unless it says otherwise:

- The store fills in the tab, and the map draws each batch as Relate confirms it, then the whole graph as read
  back from the store.
- A statement runs as `EXPLAIN`, then `PROFILE`, with its parameters if the box holds any. Timings, plan,
  notices and rows are shown as Relate reports them. "Explain only" shows the plan without running.
- The matched paths light hop by hop, in order of hop number and not in the order Relate walked them, as the
  page says: play, step, replay, fit, and a tooltip on each node. On a diagram an arrowhead shows the direction. Pause, speed, zoom
  and drag are there and are not in the browser check. With reduced motion nothing travels.
- Pressing a node on the map asks from it, with the node as the parameter `$from`.
- If the result contains paths, those are lit; paths in one row that join end to start light as one journey.
  Otherwise the page writes a second, read-only query to fetch the paths, shows it, and runs it.
- At most <!-- fact:cap -->15,000<!-- /fact --> paths are lit. Beyond that the page lights the first ones Relate
  produced and says so by the map and in the hop table.
- A statement that passes its time limit is stopped, and the store is filled again.
- Every run of a visit is kept; two runs side by side; Run 5 times; Apply and Remove for a remedy that is a
  statement; the page's three suggestions, each run as B with a sentence that says whether the answers are equal.
- Four graphs: flights on a map; the decision trace and Königsberg as diagrams; your own, from a script, on a
  circle whose positions mean nothing, as the page says.
- When a run lights nothing, the page says why in words, under the map.
- Copy link gives an address that reopens the same graph, query and parameters and runs it. For your own graph
  it carries the script when that has at most <!-- fact:own.script -->4,000<!-- /fact --> characters.

**Does not, or not yet:**

- Your own graph comes from a script of statements. A `.rl` file cannot be opened in the tab: Relate's
  WebAssembly package keeps its own layout there and has no call that reads a bundle, so
  `tools/store-to-script.mjs` writes a store out as a script instead. A
  graph of more than <!-- fact:own.placed -->2,000<!-- /fact --> nodes is drawn only in part.
- The page's suggestions cover three cases and no more: a path named only to be counted, an unbounded pattern,
  and a count of paths that made Relate walk every path. Each is offered only for a statement of one pattern.
- The sentences in plain words on a plan card cover which strategy ran a pattern and why the faster one was
  declined. The other fields are shown as Relate names them, without a sentence.
- A statement with `UNION` or with a `CALL { }` subquery is not lit. The second query comes from a scanner, not
  a parser: what it cannot handle it refuses, with the reason on the page.
- A statement that writes is run once, is not repeated, and is not lit by a second run.
- Shortest paths are by number of hops. Shortest by distance is not offered.

**Not tried, as of 6 December 2026:** Firefox, Safari, a phone, and a
visible (not headless) browser window for frame times.

## Data, licences and credits

- Airport and route data from [OpenFlights](https://openflights.org/data.php), made available under the Open
  Database License. `docs/data/flights.json` and `demo/flights.rl` are derived from it and are offered under the
  same licence. `THIRD-PARTY-NOTICES.md` says what was changed.
- The decision trace and the Königsberg data were written for this project and are under the repository's own
  licence.
- Relate and its WebAssembly package are Apache-2.0. This project is not affiliated with or endorsed by Neo4j.
- This repository's own code and text are under the Apache License 2.0 (`LICENSE`). The two flights files named
  above are under the Open Database License, not under that one.

## How this was made

Built with an AI coding agent (Claude Code, with the models Claude Fable 5.2 and, later, Claude Opus 5.5) directed
by the repository's owner. The
agent measured Relate, wrote the design, the code, the checks, the pictures and this text; the owner reviews it.
No file was copied from another project. Three approaches are carried over from the owner's earlier project
Constellate: a pinned Relate binary checked by hash, a store built by fixed statements with parameters, and a
headless-browser check of the page.

<!-- TODO, only once the film's music is made with ACE-Step and is in the film: add "The film's music was made with
ACE-Step, a music-generation model run locally on the owner's computer; the voice is the owner's own recording." -->

