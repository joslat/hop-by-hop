// What can be said about a run, and about two runs side by side. Everything here is read from the run records;
// nothing is measured or estimated by this module. No access to the document.
import { ms, number } from './format.js';
import { planModel } from './planmodel.js';

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The operator of a run's plan that took the most time of its own; null if the statement was not run. */
export function heaviest(record) {
  if (!record?.profile?.plan) return null;
  const ran = planModel(record.profile.plan).operators.filter((o) => typeof o.timeMs === 'number');
  return ran.length ? ran.reduce((a, b) => (b.timeMs > a.timeMs ? b : a)) : null;
}

/** The first line of a statement, for a card. */
export const firstLine = (statement) => { const line = statement.split('\n')[0].trim(); return line.length > 70 ? line.slice(0, 67) + '…' : line; };

/**
 * The facts of one run, in a fixed order, as [label, value] pairs. A value is a number, a text, or null when the
 * run does not have it. Two runs are compared label by label.
 */
export function facts(record) {
  const e = record.profile, heavy = heaviest(record);
  const model = e?.plan ? planModel(e.plan) : record.explain?.plan ? planModel(record.explain.plan) : null;
  const counter = (name) => (heavy ? Object.fromEntries(heavy.counters)[name] ?? null : null);
  const frontier = (name) => (heavy ? Object.fromEntries(heavy.frontier)[name] ?? null : null);
  const out = [
    ['outcome', record.status === 'ok' ? 'ran' : record.status === 'stopped' ? `stopped after ${(record.stopped.afterMs / 1000).toFixed(1)} s` : record.status],
    ['rows returned', record.status === 'ok' ? record.rowsTotal : null],
    ['execute_ms', e?.execute_ms ?? null],
    ['execute_ms, median of the repeated runs', record.repeats?.length > 1 ? median(record.repeats) : null],
    ['elapsed_ms', e?.elapsed_ms ?? null],
    ['plan_cache', e?.plan_cache ?? null],
    ['operators', model ? model.operators.filter((o) => o.fusedInto === null).map((o) => o.operator).join(' > ') : null],
    ['operator with the most time', heavy?.operator ?? null],
    ['its details', heavy?.details ?? null],
    ['its estimated rows', heavy ? (heavy.estimatedRows === null ? 'no estimate' : `${number(heavy.estimatedRows)} (${heavy.estimateProvenance})`) : null],
    ['its actual rows', heavy?.rows ?? null],
    ['kernel.rung', heavy?.kernel ?? null],
    ['frontier_decline', heavy?.frontierDecline ?? null],
    ['hops', counter('hops')],
    ['frontier.edge_visits', frontier('edge_visits')],
    ['frontier.levels', frontier('levels')],
    ['db_hits', counter('db_hits')],
    ['notices', (e ?? record.explain)?.notifications?.length ? [...new Set((e ?? record.explain).notifications.map((n) => n.title))].join(', ') : 'none'],
    ['paths lit', record.lens?.paths ? `${number(record.lens.paths.length)}${record.lens.capped ? ' (the cap)' : ''}` : null],
    ['indexes in the store', record.indexes ? (record.indexes.length ? record.indexes.join(', ') : 'none') : null],
  ];
  return out;
}

/** Two runs label by label: [{ label, a, b, differs }], leaving out a label neither run has a value for. */
export function differences(a, b) {
  const fa = new Map(facts(a)), fb = new Map(facts(b));
  return [...fa.keys()].map((label) => ({ label, a: fa.get(label), b: fb.get(label), differs: JSON.stringify(fa.get(label)) !== JSON.stringify(fb.get(label)) }))
    .filter((row) => row.a !== null || row.b !== null);
}

/** A fact's value as text: times in milliseconds, counts with separators, nothing as a dash. */
export function show(label, value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return /_ms/.test(label) ? ms(value) : number(value);
  return String(value);
}

/**
 * What applying a remedy did, said from the two sets of repeated runs and the two plans. The sentence is built
 * from the numbers, whichever way they fell.
 */
export function remedyOutcome(before, after) {
  const b = before.repeats ?? [], a = after.repeats ?? [];
  const ops = (r) => new Map(facts(r)).get('operators');
  const planChanged = ops(before) !== ops(after);
  const mb = median(b), ma = median(a);
  const overlap = a.length && b.length ? Math.min(...a) <= Math.max(...b) && Math.min(...b) <= Math.max(...a) : null;
  const range = (v) => `${ms(Math.min(...v))} to ${ms(Math.max(...v))}`;
  const parts = [planChanged ? `The plan changed: ${ops(before)} became ${ops(after)}.` : 'The plan did not change.'];
  if (a.length && b.length) {
    parts.push(`Execute time, median of ${b.length} runs before and ${a.length} after: ${ms(mb)} and ${ms(ma)}.`);
    parts.push(overlap
      ? `The two sets of runs overlap (${range(b)} before, ${range(a)} after), so the time did not change measurably here.`
      : ma < mb ? `Every run after was faster than every run before (${range(b)} before, ${range(a)} after): ${(mb / ma).toFixed(1)} times faster by the medians.`
        : `Every run after was slower than every run before (${range(b)} before, ${range(a)} after): ${(ma / mb).toFixed(1)} times slower by the medians.`);
  }
  return { planChanged, medianBefore: mb, medianAfter: ma, overlap, text: parts.join(' ') };
}
