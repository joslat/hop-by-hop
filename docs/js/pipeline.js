// One run of a statement, as design section 6 describes it:
//   1. EXPLAIN  <statement>: Relate's error, or the plan before anything runs, and the notices;
//   2. PROFILE  <statement>: rows, timings, the plan with what happened, the notices;
//   3. the lens: the paths to light (not built yet).
// The result is a run record. Nothing here touches the document.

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
export async function runStatement(engine, text, { limitMs = 20000, explainOnly = false, onStage } = {}) {
  const statement = bare(text);
  const record = { id: nextRun++, at: new Date().toISOString(), statement, status: 'running', explain: null, profile: null, rowsTotal: 0, jsonLength: 0, wallMs: null, rendered: null, remedies: new Map(), stopped: null, message: null };

  const explained = await engine.run('EXPLAIN ' + statement, { limitMs: 10000, keepRows: 0 });
  if (explained.status !== 'ok') { record.status = explained.status; record.stopped = explained; record.message = explained.message ?? null; return record; }
  if (explained.envelope.error) { record.status = 'error'; record.message = String(explained.envelope.error); return record; }
  record.explain = explained.envelope;
  record.remedies = await classifyRemedies(engine, explained.envelope.notifications);
  onStage?.('explained', record);
  if (explainOnly) { record.status = 'explained'; return record; }

  const profiled = await engine.run('PROFILE ' + statement, { limitMs, render: true });
  if (profiled.status === 'stopped') { record.status = 'stopped'; record.stopped = profiled; return record; }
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
  return record;
}
