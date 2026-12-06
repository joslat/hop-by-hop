// Says why a statement ran the way it did, on any Relate store, from the command line: what the page says about
// a run, without the page.
//
//   node tools/why.mjs <file.cypher | "statement"> [--store path/to/store.rl] [--param name=value ...] [--rows 10]
//
//   node tools/why.mjs demo/queries/10-three-flights-counting-the-paths.cypher
//   node tools/why.mjs demo/queries/decisions/02-what-d9-rests-on.cypher --store demo/decisions.rl
//   node tools/why.mjs "MATCH p = (a:Airport {iata: $from})-[:ROUTE]->{1,2}(b) RETURN count(p)" --param from=ZRH
//
// It runs PROFILE <statement> on the store with the native Relate binary, read-only, and prints: the first rows,
// Relate's times, how Relate ran each pattern, the page's reading of that (marked as the page's, with the decision
// record it is read from), Relate's notices with their remedies, and the page's suggestions with the statement
// each one offers. The sentences come from the page's own modules in docs/js (planmodel.js, suggest.js,
// lens.js, format.js): nothing is said here that the page would not say for the same run.
//
// The command line's answer is shaped differently from the envelope the page gets from Relate's WebAssembly
// build, so `adapt` turns the one into the other; what the command line's plan does not carry is left out, and
// the output says what that was. To bound an unbounded pattern the page uses the longest path it lit; here a
// second, read-only statement (the one the page derives for its lighting) is run to learn it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ms, number } from '../docs/js/format.js';
import { CAP, deriveLens, pathsOfRows } from '../docs/js/lens.js';
import { planModel, readings, whatRan } from '../docs/js/planmodel.js';
import { suggestionsFor, suggestionWords } from '../docs/js/suggest.js';
import { findRelate, jsonLines, relate, root } from './relate.mjs';

// ---- From the command line's answer to the envelope the page's modules read -------------------------------------

/** An argument of a plan operator on the command line, and where it stands in the envelope's `actual`. */
const COUNTERS = { DbHits: 'db_hits', Hops: 'hops', NeighborWalks: 'neighbor_walks', NodeReads: 'node_reads', MemoryBytes: 'memory_bytes', ExpressionBuiltBytes: 'expression_built_bytes', Loops: 'loops', ZoneSkips: 'zone_skips', Batched: 'batched' };
const NANOSECONDS = { TimeNs: 'time_ms', SeekTimeNs: 'seek_ms', WalkTimeNs: 'walk_ms' };
const FRONTIER = { FrontierEdges: 'edge_visits', FrontierLevels: 'levels', FrontierEndpoints: 'endpoints', FrontierCells: 'cells', FrontierMemoHits: 'memo_hits', FrontierMemoMisses: 'memo_misses',
  FrontierRepresentativeProofs: 'representative_proofs', FrontierSearchProven: 'search_proven', FrontierSearchDisproven: 'search_disproven', FrontierDeclinedExhausted: 'declined_exhausted', FrontierBudgetFraction: 'budget_fraction' };
// Read into a place of their own, or said by the answer as a whole: not counters of one operator.
const ELSEWHERE = new Set(['Details', 'Id', 'Rows', 'EstimatedRows', 'EstimateProvenance', 'KernelRung', 'KernelHops', 'FrontierDeclineReason', 'StartElement', 'StartBackward', 'StartReason',
  'string-representation', 'planner', 'planner-impl', 'planner-version', 'runtime', 'runtime-impl', 'runtime-version', 'version']);

/**
 * The answer of `relate query --json "PROFILE …"` as the envelope the page's modules read.
 * @param answer  { data, plan: { operatorType, args, identifiers, children }, notifications, timings, planCache, error }
 * @returns { envelope, unread }
 *   envelope: { rows, plan: { schema, profiled, statement, root }, notifications, parse_ms, plan_ms, execute_ms,
 *     elapsed_ms, plan_cache, error }; a plan operator is { operator, details, identifiers, estimated_rows,
 *     estimate_provenance, actual, children, warnings }, as planmodel.js reads it.
 *   unread: the names of the operator arguments this adapter has no place for, in the order they were met.
 * The command line gives each operator its own time and no total, so `actual.total_time_ms` is absent.
 */
export function adapt(answer) {
  const unread = new Set();
  const notices = answer.notifications ?? [];
  const node = (n) => {
    const a = n.args ?? {}, ran = 'Rows' in a;
    const actual = ran ? { rows: a.Rows, frontier_decline: a.FrontierDeclineReason ?? null, kernel: a.KernelRung ? { rung: a.KernelRung, hops: a.KernelHops ?? null } : null,
      start: 'StartReason' in a ? { element: a.StartElement ?? null, backward: a.StartBackward ?? null, reason: a.StartReason } : null, frontier: {} } : null;
    for (const [key, value] of Object.entries(a)) {
      if (ELSEWHERE.has(key)) continue;
      if (!actual) { unread.add(key); continue; }
      if (key in COUNTERS) actual[COUNTERS[key]] = value;
      else if (key in NANOSECONDS) actual[NANOSECONDS[key]] = value / 1e6;
      else if (key in FRONTIER) actual.frontier[FRONTIER[key]] = value;
      else unread.add(key);
    }
    return {
      operator: n.operatorType, details: a.Details ?? '', identifiers: n.identifiers ?? [],
      estimated_rows: a.EstimatedRows ?? null, estimate_provenance: a.EstimateProvenance ?? null, actual,
      // A notice names its operator by number; the page's plan carries the notice on that operator.
      warnings: notices.filter((w) => w.operator_id === a.Id),
      children: (n.children ?? []).map(node),
    };
  };
  const plan = answer.plan ? { schema: 'relate command line', profiled: 'Rows' in (answer.plan.args ?? {}), statement: null, root: node(answer.plan) } : null;
  const t = answer.timings ?? {};
  return {
    unread: [...unread],
    envelope: { rows: answer.data ?? [], plan, notifications: notices, error: answer.error ?? null,
      parse_ms: t.parse_ms ?? null, plan_ms: t.plan_ms ?? null, execute_ms: t.execute_ms ?? null, elapsed_ms: t.elapsed_ms ?? null, plan_cache: answer.planCache ?? null },
  };
}

// ---- The command -----------------------------------------------------------------------------------------------

function main(argv) {
  const value = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
  const takesValue = new Set(['--store', '--param', '--relate', '--rows']);
  const params = argv.flatMap((a, i) => (a === '--param' && argv[i + 1] ? [argv[i + 1]] : []));
  const what = argv.find((a, i) => !a.startsWith('--') && !takesValue.has(argv[i - 1]));
  if (!what) { console.error('Usage: node tools/why.mjs <file.cypher | "statement"> [--store <file.rl>] [--param name=value ...] [--rows 10]'); return 2; }

  const binary = findRelate(value('relate'));
  const store = value('store') ?? 'demo/flights.rl';
  const most = Math.max(0, Number(value('rows') ?? 10) || 0);
  const file = [what, path.resolve(root, what)].find((p) => existsSync(p));
  // A word that names a file and does not exist is an error, never a statement for Relate.
  if (!file && (/\.cypher$/i.test(what) || (!/\s/.test(what) && /[\\/]/.test(what)))) { console.error(`No such file: ${what}`); return 2; }
  // A query file starts with comment lines that say what it returns; Relate gets the statement only.
  const statement = (file ? readFileSync(file, 'utf8') : what).split('\n').filter((line) => !line.startsWith('//')).join('\n').trim().replace(/^(?:PROFILE|EXPLAIN)\s+/i, '');
  const ask = (text) => {
    const done = relate(binary, ['query', '-d', store, '--read-only', '--json', '--max-rows', '0', ...params.flatMap((p) => ['--param', p]), text], { timeoutMs: 300000 });
    const answer = jsonLines(done.stdout)[0];
    if (!answer) throw new Error((done.stderr || done.stdout).trim() || (done.timedOut ? 'Relate did not answer in five minutes.' : `Relate ended with status ${done.status} and no answer.`));
    return answer;
  };
  const say = (text = '') => console.log(text);
  const indent = (text, by = '  ') => String(text).split('\n').map((line) => by + line).join('\n');

  say(`Statement, on ${store} (opened read-only)${params.length ? `, with ${params.join(', ')}` : ''}:`);
  say(indent(statement));
  const { envelope, unread } = adapt(ask(`PROFILE ${statement}`));
  // The command line gives an error as an object; its message is Relate's own text.
  if (envelope.error) { say(`\nRelate refused the statement:\n${indent(typeof envelope.error === 'string' ? envelope.error : envelope.error.message ?? JSON.stringify(envelope.error))}`); return 1; }

  const rows = envelope.rows;
  say(`\nRows: ${number(rows.length)}${rows.length > most ? `; the first ${number(most)}` : ''}`);
  for (const row of rows.slice(0, most)) say(indent(JSON.stringify(row)));
  say(`\nRelate's times: parse ${ms(envelope.parse_ms)}, plan ${ms(envelope.plan_ms)}, execute ${ms(envelope.execute_ms)}, elapsed ${ms(envelope.elapsed_ms)}; plan_cache ${envelope.plan_cache}. One run, on this machine.`);

  // How each pattern ran: the page's line under its map, then each operator with the page's reading of its fields.
  const model = planModel(envelope.plan);
  say('\nHow Relate ran it');
  say(indent(whatRan(envelope.plan) ?? 'The plan names no rung for any operator, so there is nothing to say about how a pattern ran.'));
  for (const op of model.operators) {
    say(indent(`#${op.id} ${op.operator}: ${op.details}`));
    say(indent(`rows ${op.rows === null ? 'not reported' : number(op.rows)}, own time ${ms(op.timeMs)}${op.kernel ? `, kernel.rung ${op.kernel}` : ''}${op.frontierDecline ? `, frontier_decline ${op.frontierDecline}` : ''}`, '     '));
    for (const reading of readings(op)) say(indent(`${reading.text} (the page's reading of ${reading.adr}, ${reading.url})`, '     '));
  }

  say('\nRelate\'s notices');
  if (!envelope.notifications.length) say(indent('Relate gave no notice for this statement.'));
  for (const n of envelope.notifications) {
    say(indent(`${n.title}: ${n.description}`));
    say(indent(`${[n.severity, n.category, n.gql_status, n.code, `operator #${n.operator_id}`].filter((x) => x !== null && x !== undefined).join(' · ')}`, '     '));
    if (n.remedy) say(indent(`Relate's remedy: ${n.remedy}`, '     '));
  }

  // The longest path the pattern matches bounds an unbounded pattern. The page learns it from the paths it lights;
  // here the statement the page derives for its lighting is run, only when Relate's notice asks for a bound.
  let lit = null, litNote = null;
  if (envelope.notifications.some((n) => /UnboundedVariableLengthPattern/.test(n.code ?? ''))) {
    const lens = deriveLens(statement);
    if (!lens.ok) litNote = `No bound is suggested for the unbounded pattern: ${lens.why}`;
    else {
      const second = ask(lens.statement);
      if (second.error) litNote = `No bound is suggested for the unbounded pattern: Relate refused the statement that asks for its paths (${String(second.error).split('\n')[0]}).`;
      else {
        const { paths, capped } = pathsOfRows(second.data ?? []);
        lit = { source: 'statement', capped, joined: 0, longest: paths.reduce((most, p) => Math.max(most, p.rels.length), 0) };
        litNote = capped ? `No bound is suggested for the unbounded pattern: it matches more than ${number(CAP)} paths, and a bound taken from the first ${number(CAP)} could cut the others.`
          : `The pattern matches ${number(paths.length)} ${paths.length === 1 ? 'path' : 'paths'}; the longest has ${number(lit.longest)} ${lit.longest === 1 ? 'hop' : 'hops'}. (Asked with a second, read-only statement, the one the page derives for its lighting.)`;
      }
    }
  }

  say('\nThe page\'s suggestions, not Relate\'s');
  const suggestions = suggestionsFor({ statement, plan: envelope.plan, notifications: envelope.notifications, lit });
  if (litNote) say(indent(litNote));
  if (!suggestions.length) say(indent('The page has no suggestion for this statement.'));
  for (const s of suggestions) {
    say(indent(suggestionWords(s, suggestions).replace('Run it as B to see', 'Run both to see').replace('this run lit', 'the pattern matches')));
    say(indent(s.statement, '      '));
  }

  say('\nLeft out');
  say(indent('The command line\'s plan gives each operator its own time and no total, so no share of the plan\'s time is said.'));
  if (unread.length) say(indent(`Not read from the command line's plan (this tool has no place for them): ${unread.join(', ')}.`));
  return 0;
}

// Run as a command; imported by a test, only `adapt` is used.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
