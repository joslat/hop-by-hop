// Writes a Relate store out as a script of Cypher statements that builds the same graph, so that your own store
// can be pasted into the page's "Your own graph".
//
//   node tools/store-to-script.mjs path/to/store.rl > mine.cypher
//   node tools/store-to-script.mjs demo/konigsberg.rl --out mine.cypher [--piece 400]
//
// Why: Relate's WebAssembly package (1.5.0) cannot open a .rl file in a browser tab; it keeps its own directory
// layout there. A script of statements is something the page can take.
// The store is opened read-only. Every node and relationship is read with two statements; nothing is left out
// except a property whose value has no Cypher literal here (it is listed in a comment at the top).
// The script is one CREATE statement per PIECE nodes and their relationships, so that it also loads in parts.
// It is meant for graphs a page can draw: the page places at most a few thousand nodes.
import { writeFileSync } from 'node:fs';
import { findRelate, jsonLines, relate } from './relate.mjs';

const argv = process.argv.slice(2);
const store = argv.find((a, i) => !a.startsWith('--') && !['--out', '--relate', '--piece'].includes(argv[i - 1]));
const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
if (!store) { console.error('Usage: node tools/store-to-script.mjs <store.rl> [--out file.cypher]'); process.exit(2); }

const binary = findRelate(argv.includes('--relate') ? argv[argv.indexOf('--relate') + 1] : undefined);
const ask = (statement) => {
  const r = relate(binary, ['query', '-d', store, '--read-only', '--json', '--max-rows', '0', statement]);
  const answer = jsonLines(r.stdout)[0];
  if (r.status !== 0 || !answer) throw new Error((r.stderr || r.stdout).trim().slice(0, 600));
  return answer.data ?? answer.rows;
};
const nodes = ask('MATCH (n) RETURN id(n) AS id, labels(n) AS labels, properties(n) AS properties ORDER BY id');
const rels = ask('MATCH (a)-[r]->(b) RETURN id(a) AS a, id(b) AS b, type(r) AS type, properties(r) AS properties ORDER BY id(r)');

/** A name as Cypher takes it: plain when it is an identifier, in backticks otherwise. */
const name = (s) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `\`${String(s).replaceAll('`', '``')}\``);
const skipped = new Set();
/** A value as a Cypher literal, or undefined when it has none here. */
function literal(v) {
  if (typeof v === 'string') return `'${v.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n').replaceAll('\r', '\\r')}'`;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : undefined;
  if (typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) { const items = v.map(literal); return items.includes(undefined) ? undefined : `[${items.join(', ')}]`; }
  return undefined;
}
function map(properties, where) {
  const parts = [];
  for (const [key, value] of Object.entries(properties ?? {})) {
    if (value === null) continue;
    const text = literal(value);
    if (text === undefined) { skipped.add(`${where}.${key}`); continue; }
    parts.push(`${name(key)}: ${text}`);
  }
  return parts.length ? ` {${parts.join(', ')}}` : '';
}

// Each statement creates some nodes and every relationship whose two ends it has; a relationship between nodes
// of different statements is created by a statement at the end that finds its ends by a marker property, which
// the last statement removes.
const PIECE = Math.max(1, Number(argv.includes('--piece') ? argv[argv.indexOf('--piece') + 1] : 400)), MARK = 'hop_by_hop_export_id';
const pieces = [];
for (let i = 0; i < nodes.length; i += PIECE) pieces.push(nodes.slice(i, i + PIECE));
const single = pieces.length <= 1;
const pieceOf = new Map(nodes.map((n, i) => [n.id, Math.floor(i / PIECE)]));
const statements = pieces.map((piece, p) => {
  const lines = piece.map((n) => `(n${n.id}${n.labels.map((l) => `:${name(l)}`).join('')}${map(single ? n.properties : { ...n.properties, [MARK]: n.id }, n.labels[0] ?? 'node')})`);
  for (const r of rels) if (pieceOf.get(r.a) === p && pieceOf.get(r.b) === p) lines.push(`(n${r.a})-[:${name(r.type)}${map(r.properties, r.type)}]->(n${r.b})`);
  return `CREATE ${lines.join(',\n       ')}`;
});
for (const r of rels) if (pieceOf.get(r.a) !== pieceOf.get(r.b)) statements.push(`MATCH (a {${MARK}: ${r.a}}), (b {${MARK}: ${r.b}}) CREATE (a)-[:${name(r.type)}${map(r.properties, r.type)}]->(b)`);
if (!single) statements.push(`MATCH (n) REMOVE n.${MARK}`);

const head = [
  `// ${store}: ${nodes.length} nodes and ${rels.length} relationships, written out by tools/store-to-script.mjs.`,
  '// Paste this into "Your own graph" on the page, or run it on an empty Relate store.',
  ...(skipped.size ? [`// Left out, because the value has no Cypher literal here: ${[...skipped].join(', ')}.`] : []),
];
const script = `${head.join('\n')}\n${statements.join(';\n\n')}\n`;
if (out) { writeFileSync(out, script); console.error(`wrote ${out}: ${nodes.length} nodes, ${rels.length} relationships, ${statements.length} statements, ${script.length} characters`); } else process.stdout.write(script);
