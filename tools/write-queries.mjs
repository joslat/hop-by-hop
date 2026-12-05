// Writes the example queries as files, and what each returns on the committed store.
//
//   node tools/write-queries.mjs [--relate <path>]
//
// The examples the page offers (docs/data/flights.examples.json) are the one source. For each, this writes
// demo/queries/<file> with a comment that says what the query is and what it returns on demo/flights.rl, and
// it writes demo/queries/expected.json with the answers, read from the store with the relate command line.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from './relate.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const binary = findRelate(args.relate);
const store = path.join(root, 'demo/flights.rl');
const { examples } = JSON.parse(readFileSync(path.join(root, 'docs/data/flights.examples.json'), 'utf8'));

const scalar = (v) => v === null || typeof v !== 'object';
const expected = [];
for (const example of examples) {
  const r = relate(binary, ['query', '-d', store, '--read-only', '--json', '--max-rows', '0', example.statement], { timeoutMs: 120000 });
  const answer = jsonLines(r.stdout)[0];
  if (r.status !== 0 || !answer || answer.error) throw new Error(`${example.file}: ${r.stderr.trim() || r.stdout.trim().slice(0, 400)}`);
  const rows = answer.data;
  const plain = rows.every((row) => Object.values(row).every(scalar));
  // Small answers of plain values are kept whole; a larger one, or one of graph values, is kept as a row count.
  const kept = plain && rows.length <= 12 ? rows : null;
  expected.push({ n: example.n, file: example.file, rowCount: rows.length, ...(kept ? { rows: kept } : { note: plain ? 'more than 12 rows: only their number is kept' : 'the rows hold graph values: only their number is kept' }) });
  const says = kept
    ? `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}: ${kept.map((row) => Object.entries(row).map(([k, v]) => `${k} ${v}`).join(', ')).join('; ')}.`
    : `${rows.length} rows${plain ? '' : ', each a path'}.`;
  const text = [`// ${example.n}. ${example.title}`, `// ${example.shows}`, `// On demo/flights.rl it returns ${says}`, example.statement, ''].join('\n');
  writeFileSync(path.join(root, 'demo/queries', example.file), text);
  console.log(`${example.file.padEnd(40)} ${says.slice(0, 110)}`);
}
writeFileSync(path.join(root, 'demo/queries/expected.json'), JSON.stringify({ store: 'demo/flights.rl', relate: '1.5.0', answers: expected }, null, 1) + '\n');
console.log(`wrote ${expected.length} query files and demo/queries/expected.json`);
