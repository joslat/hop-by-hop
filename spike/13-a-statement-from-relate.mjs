// A statement we did not write. Relate's design record ADR-0582 names "the common distinct-reach statements"
// (`WHERE a <> b WITH DISTINCT a, b RETURN count(*)`) as a shape the frontier rung declined before that record.
// This script runs that shape on the flights, with a MATCH we wrote for our labels (the ADR gives only the rest),
// and the same question with the comparison moved after DISTINCT, and records how Relate 1.5.0 ran each. The result
// is recorded whichever way it falls. Native binary, read-only; five plain runs of each, alternating, then one
// PROFILE of each for the plan.
// Writes spike/results/13-a-statement-from-relate.json, which tools/check-numbers.mjs reads.
//
//   node spike/13-a-statement-from-relate.mjs
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';

const binary = findRelate();
const SOURCE = 'https://github.com/relatedb/relate/blob/main/docs/adr/0582-frontier-boundary-pair-and-decline-reason.md';
const MATCH = "MATCH (a:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(b:Airport)";
const forms = [
  { name: "the ADR's shape", statement: `${MATCH} WHERE a <> b WITH DISTINCT a, b RETURN count(*) AS reached` },
  { name: 'the comparison moved after DISTINCT', statement: `${MATCH} WITH DISTINCT a, b WHERE a <> b RETURN count(*) AS reached` },
];
const RUNS = 5;

const once = (statement) => {
  const r = relate(binary, ['query', '-d', 'demo/flights.rl', '--read-only', '--json', '--max-rows', '0', '--timeout', '60s', statement], { timeoutMs: 90000 });
  const answer = jsonLines(r.stdout)[0];
  if (!answer?.data) throw new Error(`no answer for: ${statement}\n${r.stderr}`);
  return answer;
};

// Plain runs, alternating between the two forms, so that neither always runs on a warmer machine.
const times = forms.map(() => []), rows = forms.map(() => null);
for (let i = 0; i < RUNS; i++) {
  forms.forEach((form, k) => { const a = once(form.statement); times[k].push(a.timings.execute_ms); rows[k] = a.data; });
}

const median = (v) => { const s = [...v].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const profileOf = (statement) => {
  const p = once(`PROFILE ${statement}`);
  let expand = null;
  const walk = (op) => { if (!op) return; if (/Expand/.test(op.operatorType ?? '')) expand = op; for (const c of op.children ?? []) walk(c); };
  walk(p.plan);
  const details = String(expand?.args?.Details ?? '');
  return {
    strategy: (details.match(/strategy: (\w+)/) ?? [null, null])[1],
    kernelRung: expand?.args?.KernelRung ?? null,
    frontierDecline: expand?.args?.FrontierDeclineReason ?? null,
    hopExpansions: Number.isFinite(Number(expand?.args?.Hops)) ? Number(expand.args.Hops) : null,
    rowsOutOfExpand: Number.isFinite(Number(expand?.rows)) ? Number(expand.rows) : null,
  };
};

const ran = forms.map((form, k) => ({
  ...form,
  rows: rows[k],
  executeMs: times[k].map((t) => Math.round(t * 10) / 10),
  medianMs: Math.round(median(times[k]) * 10) / 10,
  plan: profileOf(form.statement),
}));
const sameAnswer = JSON.stringify(ran[0].rows) === JSON.stringify(ran[1].rows);
const record = {
  about: `Two forms of one question on demo/flights.rl, native binary, read-only, ${RUNS} plain runs of each, alternating, on one laptop; then one PROFILE of each. The first form's WHERE, WITH and RETURN are the shape quoted in Relate's ADR-0582; the MATCH is ours.`,
  source: SOURCE,
  date: new Date().toISOString().slice(0, 10),
  relate: relate(binary, ['--version']).stdout.trim(),
  forms: ran,
  sameAnswer,
  ratio: Math.round((ran[1].medianMs / ran[0].medianMs) * 10) / 10,
};
writeFileSync(path.join(root, 'spike/results/13-a-statement-from-relate.json'), `${JSON.stringify(record, null, 2)}\n`);
for (const f of ran) console.log(`${f.name.padEnd(38)} ${JSON.stringify(f.rows)}  median ${f.medianMs} ms of ${f.executeMs.join(', ')}  rung ${f.plan.kernelRung}${f.plan.frontierDecline ? `, declined ${f.plan.frontierDecline}` : ''}${f.plan.hopExpansions ? `, ${f.plan.hopExpansions.toLocaleString('en-US')} hop expansions` : ''}`);
console.log(`same answer: ${sameAnswer}; the second form's median is ${record.ratio} times the first's`);
console.log('wrote spike/results/13-a-statement-from-relate.json');
