// One run of a statement, as design section 6 describes it:
//   1. EXPLAIN  <statement>: Relate's error, or the plan before anything runs, and the notices;
//   2. PROFILE  <statement>: rows, timings, the plan with what happened, the notices;
//   3. the lens: the paths to light (not built yet).
// The result is a run record. Nothing here touches the document.

import { CAP, deriveLens, pathsOfRows } from './lens.js';
import { planModel } from './planmodel.js';

const LENS_LIMIT_MS = 10000;
let nextRun = 1;

/** The statement without a leading PROFILE or EXPLAIN: the page adds its own. */
export function bare(text) {
  return text.trim().replace(/^(?:PROFILE|EXPLAIN)\s+/i, '').trim();
}

/**
 * Asks Relate whether each remedy of the notices is a statement it could run: EXPLAIN <remedy> either gives a
 * plan (a statement) or an error (advice in words). EXPLAIN never runs the statement.
 */
async function classifyRemedies(engine, notifications) {
  const kinds = new Map();
  for (const remedy of new Set((notifications ?? []).map((n) => n.remedy).filter(Boolean))) {
    const r = await engine.run('EXPLAIN ' + remedy, { limitMs: 5000, keepRows: 0 });
    const isStatement = r.status === 'ok' && !r.envelope.error && !!r.envelope.plan;
    kinds.set(remedy, { isStatement, operator: isStatement ? r.envelope.plan.root.operator : null });
  }
  return kinds;
}

/**
 * @param onStage  called with ('explained', record) when the plan is known and before the statement runs
 * @returns a run record:
 *   { id, at, statement, status, explain, profile, rowsTotal, jsonLength, wallMs, rendered, remedies, stopped, message }
 *   status: 'error' (Relate refused the statement; message is its text), 'explained' (Explain only),
 *           'ok', 'stopped' (limit, Stop or a trap; `explain` is still there), 'too-large', 'failed'
 */
export async function runStatement(engine, text, { limitMs = 20000, explainOnly = false, cap = CAP, repeat = 1, label = null, onStage } = {}) {
  const statement = bare(text);
  const record = { id: nextRun++, at: new Date().toISOString(), statement, label, status: 'running', explain: null, profile: null, rowsTotal: 0, jsonLength: 0, wallMs: null, rendered: null, remedies: new Map(), stopped: null, message: null, lens: null, repeats: null, indexes: null };

  const explained = await engine.run('EXPLAIN ' + statement, { limitMs: 10000, keepRows: 0 });
  if (explained.status !== 'ok') { record.status = explained.status; record.stopped = explained; record.message = explained.message ?? null; return record; }
  if (explained.envelope.error) { record.status = 'error'; record.message = String(explained.envelope.error); return record; }
  record.explain = explained.envelope;
  record.remedies = await classifyRemedies(engine, explained.envelope.notifications);
  onStage?.('explained', record);
  if (explainOnly) { record.status = 'explained'; return record; }

  const profiled = await engine.run('PROFILE ' + statement, { limitMs, render: true, pathsCap: cap });
  if (profiled.status === 'stopped') {
    // The statement did not end. A capped lens usually does, and shows what the statement was walking.
    record.status = 'stopped'; record.stopped = profiled;
    onStage?.('lighting', record);
    record.lens = await light(engine, record, null, cap);
    record.indexes = await indexesOf(engine);
    return record;
  }
  if (profiled.status === 'too-large') { record.status = 'too-large'; record.jsonLength = profiled.jsonLength; record.wallMs = profiled.wallMs; return record; }
  if (profiled.status !== 'ok') { record.status = 'failed'; record.message = profiled.message ?? null; return record; }
  if (profiled.envelope.error) { record.status = 'error'; record.message = String(profiled.envelope.error); return record; }
  record.profile = profiled.envelope;
  record.rowsTotal = profiled.rowsTotal;
  record.jsonLength = profiled.jsonLength;
  record.wallMs = profiled.wallMs;
  record.rendered = profiled.rendered ?? null;
  // A notice that only the profiled run carries (an estimate that missed, for example) may bring a new remedy.
  for (const [remedy, kind] of await classifyRemedies(engine, profiled.envelope.notifications.filter((n) => !record.remedies.has(n.remedy)))) record.remedies.set(remedy, kind);
  record.status = 'ok';
  // Run again, to see how much the time varies: only Relate's execute time of each run is kept.
  if (repeat > 1) {
    record.repeats = [profiled.envelope.execute_ms];
    for (let i = 1; i < repeat; i++) {
      onStage?.('repeating', record);
      const again = await engine.run('PROFILE ' + statement, { limitMs, keepRows: 0 });
      if (again.status !== 'ok' || again.envelope.error) break;
      record.repeats.push(again.envelope.execute_ms);
    }
  }
  onStage?.('lighting', record);
  record.lens = await light(engine, record, profiled, cap);
  record.indexes = await indexesOf(engine);
  return record;
}

/** The names of the indexes in the store, without the two lookup indexes every store has. Null if Relate cannot say. */
export async function indexesOf(engine) {
  const r = await engine.run('SHOW INDEXES', { limitMs: 5000 });
  if (r.status !== 'ok' || r.envelope.error) return null;
  return r.envelope.rows.filter((row) => row.type !== 'LOOKUP').map((row) => row.name).sort();
}

/** The ids of the nodes and relationships in the rows the page kept, for a statement that binds no path. */
function elementsOf(envelope) {
  const nodes = new Set(), rels = new Set();
  const visit = (value) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') {
      if (value.kind === 'node' && Array.isArray(value.labels)) nodes.add(value.id);
      else if (value.kind === 'relationship' && typeof value.type === 'string') rels.add(value.id);
    }
  };
  for (const row of envelope?.rows ?? []) for (const column of envelope.columns) visit(row[column]);
  return { nodes: [...nodes], rels: [...rels] };
}

/**
 * Finds what to light for a run (design section 7). In order: the paths in the result itself; the paths a
 * derived statement returns; the nodes and relationships in the rows, with no hop order; nothing.
 *
 * @returns { source: 'result' | 'statement' | 'elements' | 'none', why, paths?, capped?, statement?, pathVariable?,
 *            inserted?, executeMs?, wallMs?, jsonLength?, planCache?, nodes?, rels? }
 */
export async function light(engine, record, profiled, cap = CAP) {
  if (profiled?.resultPaths) {
    const { paths, capped, columns } = profiled.resultPaths;
    return { source: 'result', paths, capped, columns, why: null };
  }
  // Without paths, fall back to the nodes and relationships the rows hold, or to nothing, and say why.
  const without = (why, extra = {}) => {
    const found = elementsOf(record.profile);
    return found.nodes.length || found.rels.length ? { source: 'elements', why, ...found, ...extra } : { source: 'none', why, ...extra };
  };

  const derived = deriveLens(record.statement, { cap });
  if (!derived.ok) return without(derived.why);
  const lens = { statement: derived.statement, pathVariable: derived.pathVariable, inserted: derived.inserted };

  const explained = await engine.run('EXPLAIN ' + derived.statement, { limitMs: 5000, keepRows: 0 });
  if (explained.status !== 'ok') return without('Relate could not explain the statement the page derived for the lighting.', lens);
  if (explained.envelope.error) return without(`Relate does not accept the statement the page derived for the lighting: ${String(explained.envelope.error).split('\n')[0]}`, lens);
  const model = planModel(explained.envelope.plan);
  if (!model.readOnly) return without(`The statement's plan has ${model.unknownOperators.length === 1 ? 'the operator' : 'the operators'} ${model.unknownOperators.join(', ')}, which the page does not know to be read-only. It does not run such a statement a second time.`, lens);

  const ran = await engine.run(derived.statement, { limitMs: LENS_LIMIT_MS, keepRows: cap + 1 });
  if (ran.status === 'stopped') return without(`The statement for the lighting passed its limit of ${LENS_LIMIT_MS / 1000} s and was stopped.`, lens);
  if (ran.status !== 'ok') return without('The statement for the lighting could not be run.', lens);
  if (ran.envelope.error) return without(`The statement for the lighting failed: ${String(ran.envelope.error).split('\n')[0]}`, lens);
  const changed = Object.entries(ran.envelope.stats ?? {}).filter(([, v]) => v);
  if (changed.length) {
    engine.refill();
    return without(`The statement for the lighting changed the store (${changed.map(([k, v]) => `${k} ${v}`).join(', ')}), which it must not. The store is being filled again.`, lens);
  }
  const { paths, capped } = pathsOfRows(ran.envelope.rows, cap);
  return { source: 'statement', ...lens, paths, capped, why: null, executeMs: ran.envelope.execute_ms, elapsedMs: ran.envelope.elapsed_ms, wallMs: ran.wallMs, jsonLength: ran.jsonLength, planCache: ran.envelope.plan_cache };
}
