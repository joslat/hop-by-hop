// Measures, with the native Relate binary on demo/flights.rl, the timings the README quotes:
//   the same three-flight walk counted as airports and as paths; the same two-flight walk with and without a
//   path variable; and what Relate answers for a shortest path with a filter on each leg.
// Five runs each, read-only. Writes spike/results/06-two-ways.json, which tools/check-numbers.mjs reads.
//
//   node spike/06-two-ways.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';

const binary = findRelate();
const store = 'demo/flights.rl';
const RUNS = 5;
const fromFile = (file) => readFileSync(path.join(root, file), 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n').trim();
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const round = (x) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10);

const statements = {
  airports3: "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS n",
  paths3: "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS n",
  paths2: fromFile('demo/queries/03-counting-the-paths.cypher'),
  paths2Named: fromFile('demo/queries/04-with-a-path-variable.cypher'),
};

const result = { about: 'Timings of single statements with the native binary, read-only, on one laptop. Measurements of these runs, not claims about Relate in general.', relate: relate(binary, ['--version']).stdout.trim(), store, runsEach: RUNS, platform: `${process.platform} ${process.arch}`, statements: {} };
for (const [name, statement] of Object.entries(statements)) {
  const times = [];
  let answer = null;
  for (let i = 0; i < RUNS; i++) {
    const out = jsonLines(relate(binary, ['query', '-d', store, '--read-only', '--json', '--max-rows', '0', statement]).stdout)[0];
    times.push(out.timings.execute_ms); answer = out.data[0];
  }
  result.statements[name] = { statement, answer, executeMs: times.map(round), medianMs: round(median(times)) };
  console.log(`${name.padEnd(12)} median ${String(result.statements[name].medianMs).padStart(7)} ms   runs ${result.statements[name].executeMs.join(', ')}   ${JSON.stringify(answer)}`);
}
result.ratios = {
  pathsOverAirports: Math.round(result.statements.paths3.medianMs / result.statements.airports3.medianMs),
  namedOverUnnamed: Math.round(result.statements.paths2Named.medianMs / result.statements.paths2.medianMs * 10) / 10,
};
console.log(`counting paths took ${result.ratios.pathsOverAirports} times as long as counting airports; naming the path ${result.ratios.namedOverUnnamed} times as long as not naming it`);

// A shortest path with a filter on each leg and no upper bound: what does Relate answer?
const filtered = "MATCH p = SHORTEST 1 (:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 6000]->+(:Airport {iata: 'LHR'}) RETURN [n IN nodes(p) | n.iata] AS via";
const bounded = filtered.replace('->+', '->{1,3}');
const one = relate(binary, ['query', '-d', store, '--read-only', '--json', '--max-rows', '0', '--timeout', '20s', filtered]);
const two = relate(binary, ['query', '-d', store, '--read-only', '--json', '--max-rows', '0', '--timeout', '20s', bounded]);
result.shortestWithFilter = {
  unbounded: { statement: filtered, exitCode: one.status, answered: one.stdout.includes('"data"'), message: ((one.stderr || one.stdout).split(/\r?\n/).find((l) => l.trim()) ?? '').replace(/ \(\d+\)/, '') },
  bounded: { statement: bounded, exitCode: two.status, answer: two.stdout.includes('"data"') ? jsonLines(two.stdout)[0].data[0] : null, executeMs: two.stdout.includes('"data"') ? round(jsonLines(two.stdout)[0].timings.execute_ms) : null },
};
console.log(`shortest with a filter, unbounded: exit ${one.status}, ${result.shortestWithFilter.unbounded.message}`);
console.log(`shortest with a filter, {1,3}:     exit ${two.status}, ${JSON.stringify(result.shortestWithFilter.bounded.answer)} in ${result.shortestWithFilter.bounded.executeMs} ms`);

writeFileSync(path.join(root, 'spike/results/06-two-ways.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log('wrote spike/results/06-two-ways.json');
