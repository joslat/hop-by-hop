// Records what Relate's command line prints for the slow count of paths, with PROFILE, on demo/flights.rl:
// the row, the Expand operator's line of Relate's own plan table, and the execute time.
// The video's closing scene shows these lines (typeset, and labelled as a recorded run); nothing in it is typed.
//
//   node spike/08-profile-on-the-command-line.mjs
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';

const statement = "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS n";
const binary = findRelate();
const out = relate(binary, ['query', '-d', 'demo/flights.rl', '--read-only', '--json', '--max-rows', '0', `PROFILE ${statement}`]);
const answer = jsonLines(out.stdout)[0];
const table = answer.plan.args['string-representation'].split('\n');
const expand = table.find((line) => /\+ Expand\s/.test(line));
if (!expand) throw new Error('no Expand line in Relate\'s plan table');
const cells = expand.split('|').map((c) => c.trim()).filter(Boolean);       // operator, id, details, …
const details = cells[2];
const record = {
  about: 'One run of Relate\'s command line with PROFILE, read-only, on demo/flights.rl. The plan line is Relate\'s own text.',
  date: new Date().toISOString().slice(0, 10),
  relate: relate(binary, ['--version']).stdout.trim(),
  command: `node tools/query.mjs --profile "${statement}"`,
  statement,
  rows: answer.data,
  operator: cells[0].replace(/^[|+\s]+/, ''),
  details,
  pattern: details.split(', strategy:')[0],
  marks: [...details.slice(details.indexOf(', strategy:')).matchAll(/\[[^\]]+\]/g)].map((m) => m[0]),
  executeMs: Math.round(answer.timings.execute_ms),
};
writeFileSync(path.join(root, 'spike/results/08-profile-on-the-command-line.json'), `${JSON.stringify(record, null, 2)}\n`);
console.log(`${record.operator}: ${record.pattern}\n  ${record.marks.join('  ')}\n  rows ${JSON.stringify(record.rows)}, execute ${record.executeMs} ms\nwrote spike/results/08-profile-on-the-command-line.json`);
