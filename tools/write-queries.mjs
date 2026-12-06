// Writes the example queries as files, and what each returns on its committed store.
//
//   node tools/write-queries.mjs [--relate <path>]
//
// The examples the page offers are the one source. For each data set of docs/data/datasets.json and each of its
// examples, this writes <queries>/<file> with a comment that says what the query is and what it returns on the
// data set's store, and it writes <queries>/expected.json with the answers, read from the store with the relate
// command line.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from './relate.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const binary = findRelate(args.relate);
const { datasets } = JSON.parse(readFileSync(path.join(root, 'docs/data/datasets.json'), 'utf8'));
const scalar = (v) => v === null || typeof v !== 'object';

for (const dataset of datasets) {
  const { examples } = JSON.parse(readFileSync(path.join(root, 'docs', dataset.examples), 'utf8'));
  const dir = path.join(root, dataset.queries);
  mkdirSync(dir, { recursive: true });
  const expected = [];
  for (const example of examples) {
    const r = relate(binary, ['query', '-d', path.join(root, dataset.store), '--read-only', '--json', '--max-rows', '0', example.statement], { timeoutMs: 120000 });
    const answer = jsonLines(r.stdout)[0];
    if (r.status !== 0 || !answer || answer.error) throw new Error(`${dataset.name} ${example.file}: ${r.stderr.trim() || r.stdout.trim().slice(0, 400)}`);
    const rows = answer.data;
    const plain = rows.every((row) => Object.values(row).every(scalar));
    // Small answers of plain values are kept whole; a larger one, or one of graph values, is kept as a row count.
    const kept = plain && rows.length <= 12 ? rows : null;
    expected.push({ n: example.n, file: example.file, rowCount: rows.length, ...(kept ? { rows: kept } : { note: plain ? 'more than 12 rows: only their number is kept' : 'the rows hold graph values: only their number is kept' }) });
    const says = kept
      ? `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}: ${kept.map((row) => Object.entries(row).map(([k, v]) => `${k} ${v}`).join(', ')).join('; ')}.`
      : `${rows.length} rows${plain ? '' : ', each a path'}.`;
    writeFileSync(path.join(dir, example.file), [`// ${example.n}. ${example.title}`, `// ${example.shows}`, `// On ${dataset.store} it returns ${says}`, example.statement, ''].join('\n'));
    console.log(`${dataset.name.padEnd(11)} ${example.file.padEnd(34)} ${says.slice(0, 100)}`);
  }
  writeFileSync(path.join(dir, 'expected.json'), JSON.stringify({ store: dataset.store, relate: '1.5.0', answers: expected }, null, 1) + '\n');
}
console.log('wrote the query files and an expected.json for each data set');
