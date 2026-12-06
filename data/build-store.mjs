// Writes demo/flights.rl with the relate command line, from docs/data/flights.json and the fixed statements in
// docs/data/flights.load.json: the same data and the same statement text that the page runs in the browser.
//
//   node data/build-store.mjs [--relate <path to the relate binary>] [--out demo/flights.rl]
//
// The store is written to a new file beside the target and moved over it only when every step succeeded and the
// counts read back from the new file equal the counts of the data file. Each step's rows reach Relate as the
// parameter $rows, read by Relate itself from a JSON file (--fetch-params); no statement text is built from data.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const binary = findRelate(args.relate);
// Which data set: an entry of docs/data/datasets.json, by name. It says where the data, the statements and the store are.
const entry = JSON.parse(readFileSync(path.join(root, 'docs/data/datasets.json'), 'utf8')).datasets.find((d) => d.name === (args.dataset || 'flights'));
if (!entry) throw new Error(`There is no data set named ${args.dataset}.`);
const target = path.resolve(root, args.out || entry.store);
const data = JSON.parse(readFileSync(path.join(root, 'docs', entry.data), 'utf8'));
const load = JSON.parse(readFileSync(path.join(root, 'docs', entry.load), 'utf8'));
// What the store must hold when it is built: the data file's own count of nodes and relationships.
const expected = data.meta.counts ?? { nodes: data.meta.kept.airports, relationships: data.meta.kept.routes };
const rowsOf = (t) => t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])));

const work = mkdtempSync(path.join(os.tmpdir(), 'hop-by-hop-store-'));
if (!target.endsWith('.rl')) throw new Error('The store path must end in .rl: Relate writes a single file only for that ending, and a directory otherwise.');
// The file being built also ends in .rl, for the same reason.
const fresh = target.slice(0, -3) + '.building.rl';
mkdirSync(path.dirname(target), { recursive: true });
if (existsSync(fresh)) rmSync(fresh, { recursive: true, force: true });

try {
  for (const step of load.steps) {
    const cli = ['query', '-d', fresh, '--json'];
    let rows = 0;
    if (step.rows) {
      const file = path.join(work, `${step.name}.json`);
      const list = rowsOf(data[step.rows]);
      rows = list.length;
      writeFileSync(file, JSON.stringify(list));
      cli.push('--fetch-params', `rows=${file}`);
    }
    cli.push(step.statement);
    const started = Date.now();
    const r = relate(binary, cli, { timeoutMs: 600000 });
    const answers = jsonLines(r.stdout);
    if (r.status !== 0 || r.timedOut || answers.some((a) => a.error)) {
      throw new Error(`Step "${step.name}" failed (exit ${r.status}${r.timedOut ? ', timed out' : ''}): ${r.stderr.trim() || r.stdout.trim().slice(0, 600)}`);
    }
    console.log(`${step.name.padEnd(9)} ${String(rows).padStart(6)} rows  ${Date.now() - started} ms`);
  }

  // Read the counts back from the new file, read-only, and compare them with the data file.
  const count = (statement) => {
    const r = relate(binary, ['query', '-d', fresh, '--read-only', '--json', '--max-rows', '0', statement]);
    const answers = jsonLines(r.stdout);
    if (r.status !== 0 || answers.length !== 1 || answers[0].error) throw new Error(`Could not read back: ${statement}: ${r.stderr.trim() || r.stdout.trim().slice(0, 400)}`);
    return answers[0];
  };
  const n = (answer) => (answer.data ?? answer.rows)?.[0]?.n;
  const nodes = n(count('MATCH (a) RETURN count(a) AS n'));
  const relationships = n(count('MATCH ()-[r]->() RETURN count(r) AS n'));
  if (nodes !== expected.nodes || relationships !== expected.relationships) {
    throw new Error(`The new store holds ${nodes} nodes and ${relationships} relationships; the data file holds ${expected.nodes} and ${expected.relationships}.`);
  }
  if (!statSync(fresh).isFile()) throw new Error('Relate did not write a single file.');
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  renameSync(fresh, target);
  console.log(`wrote ${path.relative(root, target)}: ${nodes} ${entry.nodeWord}, ${relationships} ${entry.relationshipWord}, ${statSync(target).size} bytes`);
} finally {
  rmSync(work, { recursive: true, force: true });
  if (existsSync(fresh)) rmSync(fresh, { recursive: true, force: true });
}
