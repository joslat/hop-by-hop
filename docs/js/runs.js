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

/** True when Relate's engine itself stopped on a run's statement (it threw); the worker was replaced. */
export const engineStopped = (record) => record?.status === 'stopped' && record.stopped?.reason === 'trap';

/** How a run that did not end is named on a card and in a comparison. */
export const stoppedWords = (record) => `${engineStopped(record) ? "Relate's engine stopped" : 'stopped'} after ${(record.stopped.afterMs / 1000).toFixed(1)} s`;

/** Where a run was when the person pressed Stop after its statement had run to its end, in words; null if they did not. */
export const haltedAt = (record) => ({ remedies: 'while the page was asking Relate about a remedy', repeat: 'while the statement was being run again', lens: 'while the page was asking for the paths to light' }[record?.halted] ?? null);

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
    ['outcome', record.status === 'ok' ? 'ran' : record.status === 'stopped' ? stoppedWords(record) : record.status],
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
    ['parameters', record.params ? JSON.stringify(record.params) : null],
    ['notices', (e ?? record.explain)?.notifications?.length ? [...new Set((e ?? record.explain).notifications.map((n) => n.title))].join(', ') : 'none'],
    // Paths of a result that join are lit as one journey: the count is of the paths, and the journeys are named.
    ['paths lit', !record.lens?.paths ? null : record.lens.joined
      ? `${number(record.lens.values)}, as ${number(record.lens.paths.length)} ${record.lens.paths.length === 1 ? 'journey' : 'journeys'}${record.lens.capped ? ' (the cap)' : ''}`
      : `${number(record.lens.paths.length)}${record.lens.capped ? ' (the cap)' : ''}`],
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

/**
 * Whether two runs returned the same rows, as far as the page can tell: 'same', 'different', or null when one of
 * them did not run to its end. The page keeps the first rows of a result only (500), so for a longer result
 * `kept` says how many were compared.
 */
export function sameRows(a, b) {
  if (a?.status !== 'ok' || b?.status !== 'ok' || !a.profile?.rows || !b.profile?.rows) return null;
  const same = a.rowsTotal === b.rowsTotal && JSON.stringify(a.profile.rows) === JSON.stringify(b.profile.rows);
  return { same, total: a.rowsTotal, kept: a.profile.rows.length };
}

/**
 * What is said over two runs when the second is one of the page's suggestions for the first (suggest.js), from
 * the two records: whether the question is the same, what each returned, and how Relate ran each.
 * @param kind  'distinct' (another question), 'unnamed' (the same question), 'bounded' (another statement)
 */
export function suggestionOutcome(a, b, kind = 'distinct') {
  // The one number a run returned: one row with one column that is a number; null otherwise.
  const only = (r) => { const row = r.status === 'ok' && r.rowsTotal === 1 ? r.profile?.rows?.[0] : null; const values = row ? Object.values(row) : []; return values.length === 1 && typeof values[0] === 'number' ? values[0] : null; };
  const rung = (r) => (r.profile?.plan ? planModel(r.profile.plan).operators.find((o) => o.kernel)?.kernel ?? null : null);
  const how = (r) => (r.profile ? `${rung(r) ? `kernel.rung ${rung(r)}, ` : ''}execute_ms ${ms(r.profile.execute_ms)}` : r.status === 'stopped' ? stoppedWords(r) : r.status);
  const na = only(a), nb = only(b), rows = sameRows(a, b);
  const times = `A: ${how(a)}. B: ${how(b)}.`;
  if (kind === 'distinct') {
    return { text: `Two different questions, so this is not a before and after. Run ${a.id} (A) counted paths${na === null ? '' : `: ${number(na)}`}. `
      + `Run ${b.id} (B) counted the distinct nodes at the ends of those paths${nb === null ? '' : `: ${number(nb)}`}. ${times}` };
  }
  // The same question, or a statement that should return the same rows: said as it fell, from the rows themselves.
  const answers = rows === null ? 'One of the two runs did not run to its end, so their answers cannot be compared.'
    : rows.same ? (na !== null ? `Both runs returned ${number(na)}.` : `The two runs returned the same ${number(rows.total)} ${rows.total === 1 ? 'row' : 'rows'}${rows.kept < rows.total ? ` (the first ${number(rows.kept)} were compared)` : ''}.`)
      : (na !== null && nb !== null ? `The answers differ: ${number(na)} and ${number(nb)}.` : 'The two runs did not return the same rows.');
  const opening = kind === 'unnamed' ? `The same question: run ${b.id} (B) is run ${a.id} (A) without the path's name.`
    : `Another statement: run ${b.id} (B) is run ${a.id} (A) with the pattern bounded.`;
  return { text: `${opening} ${answers} ${times} One run each, in this browser.`, same: rows?.same ?? null };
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
    // A median of 0 ms (a timer too coarse for the run) gives no ratio: the ranges are said and the ratio is left out.
    const times = (slow, fast, word) => (fast > 0 ? `: ${(slow / fast).toFixed(1)} times ${word} by the medians.` : '.');
    parts.push(overlap
      ? `The two sets of runs overlap (${range(b)} before, ${range(a)} after), so the time did not change measurably here.`
      : ma < mb ? `Every run after was faster than every run before (${range(b)} before, ${range(a)} after)${times(mb, ma, 'faster')}`
        : `Every run after was slower than every run before (${range(b)} before, ${range(a)} after)${times(ma, mb, 'slower')}`);
  }
  return { planChanged, medianBefore: mb, medianAfter: ma, overlap, text: parts.join(' ') };
}
