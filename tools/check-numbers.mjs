// Compares every marked number in README.md and REPRODUCE.md, and every answer in demo/queries/expected.json,
// with what the queries return on the committed stores (and, for a timing, with the recorded run). Exits 1 if anything differs.
//
//   node tools/check-numbers.mjs [--relate <path>] [--readme README.md]
//
// A number in the README stands between <!-- fact:name --> and <!-- /fact -->; tools/facts.json gives the query
// for each name. The store is always opened read-only.
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from './relate.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const binary = findRelate(args.relate);
const { facts, store } = JSON.parse(readFileSync(path.join(root, 'tools/facts.json'), 'utf8'));
// The README, and REPRODUCE.md beside it (the longer account the README links to): both carry marked numbers.
const readme = (args.readme ? [args.readme] : ['README.md', 'REPRODUCE.md']).filter((file) => existsSync(path.resolve(root, file))).map((file) => readFileSync(path.resolve(root, file), 'utf8')).join('\n');
const number = new Intl.NumberFormat('en-GB');

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); };

const cache = new Map();
/** The rows a statement returns on the store, read-only. Comment lines of a query file are left to Relate. */
function rows(statement, on = store) {
  const key = `${on}\n${statement}`;
  if (!cache.has(key)) {
    const r = relate(binary, ['query', '-d', path.join(root, on), '--read-only', '--json', '--max-rows', '0', statement], { timeoutMs: 120000 });
    const answer = jsonLines(r.stdout)[0];
    if (r.status !== 0 || !answer || answer.error) throw new Error(`${on} did not answer: ${statement.slice(0, 80)}: ${r.stderr.trim() || r.stdout.trim().slice(0, 300)}`);
    cache.set(key, answer.data);
  }
  return cache.get(key);
}
const statementOf = (file) => readFileSync(path.join(root, file), 'utf8').split('\n').filter((line) => !line.startsWith('//')).join('\n').trim();

function valueOf(fact) {
  // A file's size in megabytes, to one decimal place: a number of the repository, not of the data.
  if (fact.megabytesOf) return Math.round(statSync(path.join(root, fact.megabytesOf)).size / 1e5) / 10;
  // A constant of the page's code, read from the source file that defines it.
  if (fact.constantIn) {
    const found = new RegExp(fact.pattern).exec(readFileSync(path.join(root, fact.constantIn), 'utf8'));
    if (!found) throw new Error(`${fact.name}: ${fact.pattern} was not found in ${fact.constantIn}`);
    return Number(found[1]);
  }
  // A measurement that was recorded once (a timing): read from the file that records it, by a dotted key.
  // The check says that the README quotes the recorded run; it does not measure again.
  if (fact.recorded) {
    const value = fact.key.split('.').reduce((at, k) => at?.[k], JSON.parse(readFileSync(path.join(root, fact.recorded), 'utf8')));
    if (typeof value !== 'number') throw new Error(`${fact.name}: no number at ${fact.key} in ${fact.recorded}`);
    return value;
  }
  const data = rows(fact.statement ?? statementOf(fact.file), fact.store ?? store);
  if (fact.statement) return data[0].value;
  if (fact.rows) return data.length;
  if (fact.sum) return data.reduce((total, row) => total + row[fact.sum], 0);
  const row = fact.where ? data.find((r) => Object.entries(fact.where).every(([k, v]) => r[k] === v)) : data[0];
  if (!row) throw new Error(`${fact.name}: no row where ${JSON.stringify(fact.where)}`);
  return row[fact.column];
}

// ---- The README's numbers ---------------------------------------------------------------------------------
const byName = new Map(facts.map((f) => [f.name, f]));
const marks = [...readme.matchAll(/<!-- fact:([\w.]+) -->([^<]*)<!-- \/fact -->/g)];
check('the README has marked numbers', marks.length > 0, `${marks.length} marks`);
for (const [, name, written] of marks) {
  const fact = byName.get(name);
  if (!fact) { check(`README ${name}`, false, 'no query in tools/facts.json'); continue; }
  const value = valueOf(fact);
  check(`README ${name}`, written.trim() === number.format(value), `written ${written.trim()}, ${fact.recorded ? `the recorded run (${fact.recorded}) says` : fact.constantIn ? 'the code says' : fact.megabytesOf ? 'the file is' : 'the store says'} ${number.format(value)}`);
}
// Every file of the repository that the README or REPRODUCE.md names (in a command or in code) must exist.
const named = [...new Set([...readme.matchAll(/(?<![\w/.-])((?:demo|docs|tools|test|data|spike|design|video)\/[\w./-]+\.(?:cypher|mjs|json|rl|md|html|png|svg|js|yml))/g)].map((m) => m[1]))];
const missing = named.filter((file) => !existsSync(path.join(root, file)));
check(`every file the README names exists (${named.length} named)`, missing.length === 0, missing.join(', '));
const used = new Set(marks.map((m) => m[1]));
for (const fact of facts) if (!used.has(fact.name)) check(`tools/facts.json ${fact.name}`, false, 'listed, and not used in the README');
// A number of four digits or more that stands outside a mark was typed by hand, with a thousands comma or without. Addresses, hashes, code and
// quoted output are left out of this search; years and versions are not counts.
const prose = readme.replace(/<!-- fact:[\w.]+ -->[^<]*<!-- \/fact -->/g, '').replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '').replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '');
const loose = [...prose.matchAll(/(?<![\w.,-])(?:\d{1,3}(?:,\d{3})+|(?!(?:19|20)\d\d(?!\d))\d{4,})(?![\w-])/g)].map((m) => m[0]);
check('no large number in the README stands outside a mark', loose.length === 0, loose.slice(0, 8).join(' '));

// ---- The example queries' answers --------------------------------------------------------------------------
for (const dataset of JSON.parse(readFileSync(path.join(root, 'docs/data/datasets.json'), 'utf8')).datasets) {
  const expected = JSON.parse(readFileSync(path.join(root, dataset.queries, 'expected.json'), 'utf8'));
  for (const answer of expected.answers) {
    const data = rows(statementOf(`${dataset.queries}/${answer.file}`), dataset.store);
    const same = data.length === answer.rowCount && (!answer.rows || JSON.stringify(data) === JSON.stringify(answer.rows));
    check(`${dataset.queries}/${answer.file}`, same, `${data.length} ${data.length === 1 ? 'row' : 'rows'}${answer.rows && answer.rows.length === 1 ? `: ${JSON.stringify(data[0])}` : ''}`);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
