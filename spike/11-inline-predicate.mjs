// Records the two findings about a shortest path with a filter on each leg, with the native binary, read-only:
//   1. with a filter on each hop inside the quantified pattern (in the relationship, or in a parenthesized group)
//      and no upper bound, the process overflows its stack; without the filter it answers;
//   2. with the inline filter and a bound, Relate's plan shows the walker enumerating every path.
// Writes spike/results/11-inline-predicate.json, which tools/check-numbers.mjs reads.
//
//   node spike/11-inline-predicate.mjs
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';

const binary = findRelate();
const ZRH_LHR = "(:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 6000]->+(:Airport {iata: 'LHR'})";
const forms = [
  { name: 'inline filter, no upper bound', store: 'demo/flights.rl', statement: `MATCH p = SHORTEST 1 ${ZRH_LHR} RETURN length(p) AS hops` },
  { name: 'filter in a parenthesized group, no upper bound', store: 'demo/flights.rl', statement: "MATCH p = SHORTEST 1 (:Airport {iata: 'ZRH'}) ((a)-[r:ROUTE]->(b) WHERE r.km < 6000)+ (:Airport {iata: 'LHR'}) RETURN length(p) AS hops" },
  { name: 'no filter, no upper bound', store: 'demo/flights.rl', statement: "MATCH p = SHORTEST 1 (:Airport {iata: 'ZRH'})-[:ROUTE]->+(:Airport {iata: 'LHR'}) RETURN length(p) AS hops" },
  { name: 'inline filter, bounded {1,3}', store: 'demo/flights.rl', statement: `MATCH p = SHORTEST 1 ${ZRH_LHR.replace('->+', '->{1,3}')} RETURN length(p) AS hops` },
  // A WHERE after SHORTEST 1 is applied after the shortest path is chosen: it asks another question. Shown so.
  { name: 'WHERE after SHORTEST 1 filters after the choice: no row, though two-flight paths exist', store: 'demo/flights.rl', statement: "MATCH p = SHORTEST 1 (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(:Airport {iata: 'LHR'}) WHERE length(p) > 1 RETURN length(p) AS hops" },
  { name: 'inline filter, no upper bound, on the 20-node decision trace', store: 'demo/decisions.rl', statement: "MATCH p = SHORTEST 1 (:Decision {key: 'D9'})-[c:CITES WHERE c IS NOT NULL]->+(:Decision {key: 'D1'}) RETURN length(p) AS hops" },
];

const ran = forms.map((form) => {
  const started = Date.now();
  const r = relate(binary, ['query', '-d', form.store, '--read-only', '--json', '--max-rows', '0', '--timeout', '30s', form.statement], { timeoutMs: 60000 });
  const answer = r.stdout.includes('"data"') ? jsonLines(r.stdout)[0] : null;
  const said = (r.stderr || r.stdout).split(/\r?\n/).find((l) => l.trim()) ?? '';
  return { ...form, exitCode: r.status, answered: Boolean(answer), rows: answer?.data ?? null, executeMs: answer ? Math.round(answer.timings.execute_ms) : null, wallMs: Date.now() - started, message: answer ? null : said.replace(/ \(\d+\)/, '') };
});

// The bounded form, profiled: how Relate ran the pattern.
const bounded = forms.find((f) => f.name === 'inline filter, bounded {1,3}').statement;
const profiled = jsonLines(relate(binary, ['query', '-d', 'demo/flights.rl', '--read-only', '--json', '--max-rows', '0', `PROFILE ${bounded}`]).stdout)[0];
let expand = null;
const walk = (op) => { if (!op) return; if (/Expand/.test(op.operatorType ?? '')) expand = op; for (const c of op.children ?? []) walk(c); };
walk(profiled.plan);
const details = String(expand?.args?.Details ?? '');   // the command line's plan: KernelRung and FrontierDeclineReason are its own fields
const record = {
  about: 'A shortest path with a filter on each leg, on demo/flights.rl, with the native binary, read-only. Single runs on one laptop.',
  date: new Date().toISOString().slice(0, 10),
  relate: relate(binary, ['--version']).stdout.trim(),
  forms: ran,
  boundedProfile: {
    statement: `PROFILE ${bounded}`,
    rows: profiled.data,
    executeMs: Math.round(profiled.timings.execute_ms),
    strategy: (details.match(/strategy: (\w+)/) ?? [null, null])[1],
    kernelRung: expand?.args?.KernelRung ?? null,
    frontierDecline: expand?.args?.FrontierDeclineReason ?? null,
    hopExpansions: Number(expand?.args?.Hops ?? NaN),
  },
};
writeFileSync(path.join(root, 'spike/results/11-inline-predicate.json'), `${JSON.stringify(record, null, 2)}\n`);
for (const f of ran) console.log(`${f.name.padEnd(62)} ${f.answered ? `answered ${JSON.stringify(f.rows)} in ${f.executeMs} ms` : `no answer (exit ${f.exitCode}): ${f.message}`}`);
console.log(`bounded, profiled: strategy ${record.boundedProfile.strategy}, kernel.rung ${record.boundedProfile.kernelRung}, frontier_decline ${record.boundedProfile.frontierDecline}, ${record.boundedProfile.hopExpansions.toLocaleString('en-US')} hop expansions, ${record.boundedProfile.executeMs} ms`);
console.log('wrote spike/results/11-inline-predicate.json');
