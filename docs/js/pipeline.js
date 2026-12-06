// One run of a statement, as design section 6 describes it:
//   1. EXPLAIN  <statement>: Relate's error, or the plan before anything runs, and the notices;
//   2. PROFILE  <statement>: rows, timings, the plan with what happened, the notices;
//   3. the lens: the paths to light, from the result or from a second, read-only statement (lens.js).
// The result is a run record. Nothing here touches the document.

import { CAP, deriveLens, pathsOfRows } from './lens.js';
import { planModel } from './planmodel.js';

const LENS_LIMIT_MS = 10000;
let nextRun = 1;

/** The statement without a leading PROFILE or EXPLAIN: the page adds its own. */
export function bare(text) {
  return text.trim().replace(/^(?:PROFILE|EXPLAIN)\s+/i, '').trim();
}

/** True when a result's stats say the statement changed the store. */
const wrote = (envelope) => Object.values(envelope?.stats ?? {}).some((v) => v);

/** True when the person pressed Stop on this engine call: the whole run ends there, not only the call. */
const byPerson = (result) => result.status === 'stopped' && result.reason === 'stop';

/** How an engine call that did not end is said: stopped by the person, by Relate's engine, or by its time limit. */
const ended = (what, r) => (r.reason === 'stop' ? `You stopped ${what} after ${(r.afterMs / 1000).toFixed(1)} s.`
  : r.reason === 'trap' ? `Relate's engine stopped on ${what} (${r.message}).`
    : `${what[0].toUpperCase()}${what.slice(1)} passed its limit of ${r.limitMs / 1000} s and was stopped.`);

/**
 * Asks Relate whether each remedy of the notices is a statement it could run: EXPLAIN <remedy> either gives a
 * plan (a statement) or an error (advice in words). EXPLAIN never runs the statement. A check that did not end
 * says neither: the remedy is kept as not checked. Returns the stopped call if the person pressed Stop, else null.
 */
async function classifyRemedies(engine, notifications, kinds) {
  for (const remedy of new Set((notifications ?? []).map((n) => n.remedy).filter(Boolean))) {
    if (kinds.has(remedy)) continue;
    const r = await engine.run('EXPLAIN ' + remedy, { limitMs: 5000, keepRows: 0 });
    if (byPerson(r)) return r;
    const isStatement = r.status === 'ok' && !r.envelope.error && !!r.envelope.plan;
    kinds.set(remedy, { isStatement, checked: r.status === 'ok', operator: isStatement ? r.envelope.plan.root.operator : null });
  }
  return null;
}

/**
 * @param params   the statement's parameters, an object or null: given to the EXPLAIN, the PROFILE and the lens
 * @param onStage  called with ('explained', record) when the plan is known and before the statement runs
 * @returns a run record:
 *   { id, at, statement, params, status, explain, profile, rowsTotal, jsonLength, wallMs, rendered, remedies, stopped, message,
 *     lens, repeats, notRepeated, halted, indexes }
 *   status: 'error' (Relate refused the statement; message is its text), 'explained' (Explain only),
 *           'ok', 'stopped' (limit, Stop or a trap, before the statement had run to its end), 'too-large', 'failed'
 *   stopped: the engine call that was stopped, with `stage` when it was not the statement itself:
 *            'explain' (no plan yet) or 'remedies' (the plan is there; the statement was not run)
 *   halted:  the statement ran to its end and the person pressed Stop afterwards: 'remedies', 'repeat' or 'lens'.
 *            Nothing more was run for this record.
 *   notRepeated: a repeat was asked for and the statement writes, so it was run once
 */
export async function runStatement(engine, text, { limitMs = 20000, explainOnly = false, cap = CAP, repeat = 1, label = null, params = null, onStage } = {}) {
  const statement = bare(text);
  const record = { id: nextRun++, at: new Date().toISOString(), statement, params, label, status: 'running', explain: null, profile: null, rowsTotal: 0, jsonLength: 0, wallMs: null, rendered: null, remedies: new Map(), stopped: null, message: null, lens: null, repeats: null, notRepeated: false, halted: null, indexes: null };
  const began = performance.now();
  // The person pressed Stop after the statement had run to its end: nothing more is run, and nothing is lit.
  const halt = (stage) => {
    record.halted = stage;
    record.lens ??= { source: 'none', why: 'You stopped the run before the page asked for the paths to light.' };
    return record;
  };

  const explained = await engine.run('EXPLAIN ' + statement, { params, limitMs: 10000, keepRows: 0 });
  if (explained.status !== 'ok') { record.status = explained.status; record.stopped = explained.status === 'stopped' ? { ...explained, stage: 'explain' } : explained; record.message = explained.message ?? null; return record; }
  if (explained.envelope.error) { record.status = 'error'; record.message = String(explained.envelope.error); return record; }
  record.explain = explained.envelope;
  const stoppedCheck = await classifyRemedies(engine, explained.envelope.notifications, record.remedies);
  // Stop while a remedy was being checked: the run ends here, with the time since it began. The statement was not run.
  if (stoppedCheck) { record.status = 'stopped'; record.stopped = { ...stoppedCheck, stage: 'remedies', afterMs: performance.now() - began }; return record; }
  onStage?.('explained', record);
  if (explainOnly) { record.status = 'explained'; return record; }

  const profiled = await engine.run('PROFILE ' + statement, { params, limitMs, render: true, pathsCap: cap });
  if (profiled.status === 'stopped') {
    // The statement did not end. A capped lens usually does, and shows what the statement was walking.
    record.status = 'stopped'; record.stopped = profiled;
    onStage?.('lighting', record);
    record.lens = await light(engine, record, null, cap);
    if (record.lens.stopped?.reason !== 'stop') record.indexes = await indexesOf(engine);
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
  record.status = 'ok';
  if (await classifyRemedies(engine, profiled.envelope.notifications, record.remedies)) return halt('remedies');
  // Run again, to see how much the time varies: only Relate's execute time of each run is kept.
  // A statement that writes is not run again: each run would write once more, and only the first is reported.
  if (repeat > 1 && wrote(profiled.envelope)) record.notRepeated = true;
  else if (repeat > 1) {
    record.repeats = [profiled.envelope.execute_ms];
    for (let i = 1; i < repeat; i++) {
      onStage?.('repeating', record);
      const again = await engine.run('PROFILE ' + statement, { params, limitMs, keepRows: 0 });
      if (byPerson(again)) return halt('repeat');
      if (again.status !== 'ok' || again.envelope.error) break;
      record.repeats.push(again.envelope.execute_ms);
    }
  }
  onStage?.('lighting', record);
  record.lens = await light(engine, record, profiled, cap);
  if (record.lens.stopped?.reason === 'stop') return halt('lens');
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
 * @returns { source: 'result' | 'statement' | 'elements' | 'none', why, paths?, capped?, values?, joined?, statement?,
 *            pathVariable?, inserted?, first?, patternWalks?, statementWalks?, executeMs?, wallMs?, jsonLength?,
 *            planCache?, nodes?, rels?, stopped? }     stopped: the engine call of the lighting that did not end
 */
export async function light(engine, record, profiled, cap = CAP) {
  if (profiled?.resultPaths) {
    const { paths, capped, columns, values, joined } = profiled.resultPaths;
    return { source: 'result', paths, capped, columns, values, joined, why: null };
  }
  // Without paths, fall back to the nodes and relationships the rows hold, or to nothing, and say why.
  const without = (why, extra = {}) => {
    const found = elementsOf(record.profile);
    return found.nodes.length || found.rels.length ? { source: 'elements', why, ...found, ...extra } : { source: 'none', why, ...extra };
  };

  const derived = deriveLens(record.statement, { cap });
  if (!derived.ok) return without(derived.why);
  const lens = { statement: derived.statement, pathVariable: derived.pathVariable, inserted: derived.inserted, first: derived.first, patternWalks: derived.patternWalks, statementWalks: derived.statementWalks };

  // The lens keeps the statement's MATCH and WHERE, so it needs the statement's parameters.
  const params = record.params ?? null;
  const explained = await engine.run('EXPLAIN ' + derived.statement, { params, limitMs: 5000, keepRows: 0 });
  if (explained.status === 'stopped') return without(ended('the EXPLAIN of the statement the page derived for the lighting', explained), { ...lens, stopped: explained });
  if (explained.status !== 'ok') return without('Relate could not explain the statement the page derived for the lighting.', lens);
  if (explained.envelope.error) return without(`Relate does not accept the statement the page derived for the lighting: ${String(explained.envelope.error).split('\n')[0]}`, lens);
  const model = planModel(explained.envelope.plan);
  if (!model.readOnly) return without(`The statement's plan has ${model.unknownOperators.length === 1 ? 'the operator' : 'the operators'} ${model.unknownOperators.join(', ')}, which the page does not know to be read-only. It does not run such a statement a second time.`, lens);

  const ran = await engine.run(derived.statement, { params, limitMs: LENS_LIMIT_MS, keepRows: cap + 1 });
  if (ran.status === 'stopped') return without(ended('the statement for the lighting', ran), { ...lens, stopped: ran });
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
