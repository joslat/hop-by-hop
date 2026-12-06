// Turns the plan Relate returns with PROFILE or EXPLAIN into a flat list of operators the page can draw.
// Nothing Relate reported is dropped: a field this module does not name ends up in an operator's `more` list.
// No access to the document.
import { number } from './format.js';

/**
 * Operators that only read, as seen in plans of Relate 1.5.0 (spike 3). The page reruns a statement for the
 * lighting only if every operator of its plan is on this list. The list grows only by an observed plan.
 * CallSubquery is not on it: the plan does not show a subquery's body, and a body may write
 * (CALL { WITH b SET b.flag = 1 … } plans as ProduceResults > CallSubquery > Expand).
 */
export const READ_OPERATORS = new Set([
  'ProduceResults', 'EagerAggregation', 'Projection', 'Expand', 'Optional(Expand)', 'NodeByLabelScan', 'NodeByLabelSeek',
  'NodeIndexSeek', 'NodeIndexSeekByRange', 'Unwind', 'Union',
]);

/** Counters of `actual` that are shown when they are not zero, in this order. */
export const COUNTERS = ['db_hits', 'hops', 'neighbor_walks', 'node_reads', 'loops', 'seek_ms', 'walk_ms', 'memory_bytes', 'expression_built_bytes', 'zone_skips'];

const NODE_FIELDS = new Set(['operator', 'details', 'identifiers', 'estimated_rows', 'estimate_provenance', 'actual', 'fused_into', 'fused_metrics', 'body_of', 'children', 'warnings']);
const ACTUAL_FIELDS = new Set(['rows', 'time_ms', 'total_time_ms', 'batched', 'frontier', 'frontier_decline', 'start', 'kernel', ...COUNTERS]);

const isEmpty = (v) => v === null || v === undefined || v === 0 || v === false || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * @param plan  the `plan` object of an envelope: { schema, profiled, statement, root }
 * @returns { schema, profiled, statement, operators, totalMs, mostTime, readOnly, unknownOperators }
 *   operators: in Relate's order, parent first. An operator's `id` is its place in that order, which is the
 *   number a notice's `operator_id` and a `fused_into` refer to.
 */
export function planModel(plan) {
  const operators = [];
  const walk = (node, depth, parent) => {
    const id = operators.length;
    const a = node.actual ?? null;
    const more = [];
    for (const [k, v] of Object.entries(node)) if (!NODE_FIELDS.has(k) && !isEmpty(v)) more.push([k, v]);
    if (a) for (const [k, v] of Object.entries(a)) if (!ACTUAL_FIELDS.has(k) && !isEmpty(v)) more.push([`actual.${k}`, v]);
    const op = {
      id, depth, parent, children: [],
      operator: node.operator,
      details: node.details ?? '',
      identifiers: node.identifiers ?? [],
      estimatedRows: node.estimated_rows ?? null,
      estimateProvenance: node.estimate_provenance ?? null,
      ran: a !== null,
      rows: a?.rows ?? null,
      timeMs: a?.time_ms ?? null,
      totalTimeMs: a?.total_time_ms ?? null,
      counters: a ? COUNTERS.filter((k) => !isEmpty(a[k])).map((k) => [k, a[k]]) : [],
      kernel: a?.kernel?.rung ?? null,
      kernelHops: a?.kernel?.hops ?? null,
      frontier: a?.frontier ? Object.entries(a.frontier).filter(([, v]) => !isEmpty(v)) : [],
      frontierDecline: a?.frontier_decline ?? null,
      start: a?.start ?? null,
      batched: a?.batched ?? null,
      fusedInto: node.fused_into ?? null,
      fusedMetrics: node.fused_metrics ?? null,
      bodyOf: node.body_of ?? null,
      warnings: node.warnings ?? [],
      more,
      timeShare: null,
      mostTime: false,
    };
    operators.push(op);
    if (parent !== null) operators[parent].children.push(id);
    for (const child of node.children ?? []) walk(child, depth + 1, id);
  };
  walk(plan.root, 0, null);

  const timed = operators.filter((o) => typeof o.timeMs === 'number');
  const totalMs = typeof operators[0].totalTimeMs === 'number' ? operators[0].totalTimeMs : timed.reduce((s, o) => s + o.timeMs, 0);
  let most = null;
  for (const o of timed) {
    o.timeShare = totalMs > 0 ? Math.min(1, o.timeMs / totalMs) : null;
    if (most === null || o.timeMs > most.timeMs) most = o;
  }
  if (most && timed.length > 1) most.mostTime = true;

  const unknownOperators = [...new Set(operators.map((o) => o.operator).filter((name) => !READ_OPERATORS.has(name)))];
  return {
    schema: plan.schema ?? null, profiled: plan.profiled === true, statement: plan.statement ?? null,
    operators, totalMs: timed.length ? totalMs : null, mostTime: most && timed.length > 1 ? most.id : null,
    readOnly: unknownOperators.length === 0, unknownOperators,
  };
}

const ADR = 'https://github.com/relatedb/relate/blob/main/docs/adr/';
const RUNGS = { adr: 'ADR-0538', url: ADR + '0538-traversal-rung-observability.md' };
const FRONTIER = { adr: 'ADR-0478', url: ADR + '0478-frontier-nfa-qpp-kernel.md' };
const DECLINES = { adr: 'ADR-0582', url: ADR + '0582-frontier-boundary-pair-and-decline-reason.md' };

/**
 * What an operator's fields say, in plain words: [{ text, adr, url }]. These are the page's reading of Relate's
 * decision records, each named beside the sentence; the fields themselves are always shown unchanged. A value
 * the records read for this page do not cover gets no sentence, or one that only repeats the value.
 *   ADR-0538: the rung that served a clause is the chain, the hub-star, the frontier-NFA rung or the per-row
 *             walker, and it is the walker when every rung declines.
 *   ADR-0478: the frontier rung works on distinct (node, state) pairs and is bounded by the pair set, never by
 *             the path count; full enumeration, path counts and selectors keep the depth-first walk.
 *   ADR-0582: the decline field carries the reason the frontier rung declined: on shape, on cost, or because
 *             of what the statement asks for.
 */
export function readings(op) {
  const out = [];
  const counters = Object.fromEntries(op.counters), frontier = Object.fromEntries(op.frontier);
  if (op.kernel === 'walker') out.push({ ...RUNGS, text: `The per-row walker ran this pattern: it follows paths one at a time${counters.hops ? `, here in ${number(counters.hops)} hop expansions` : ''}. It is the rung Relate uses when every other one declines.` });
  else if (op.kernel === 'frontier-nfa') out.push({ ...FRONTIER, text: `The frontier rung ran this pattern: it advances level by level over distinct (node, state) pairs${frontier.edge_visits ? `, here with ${number(frontier.edge_visits)} edge visits${frontier.levels ? ` in ${number(frontier.levels)} levels` : ''}` : ''}. Its work is bounded by those pairs, not by the number of paths.` });
  else if (op.kernel === 'chain') out.push({ ...RUNGS, text: `The chain rung ran this pattern as a fixed number of hops${op.kernelHops ? ` (${number(op.kernelHops)})` : ''}.` });
  // The details name one strategy and kernel.rung another: said only for that case, and only what ADR-0538 says.
  if (op.kernel && op.kernel !== 'frontier-nfa' && /strategy: FrontierNfa/.test(op.details)) out.push({ ...RUNGS, text: `The details say strategy: FrontierNfa and kernel.rung says ${op.kernel}. The two do not contradict each other: Relate chooses the rung while the statement runs, inside this one operator, so the plan's details read the same whichever rung runs. kernel.rung names the one that ran.` });
  if (op.frontierDecline) {
    // Only what Relate's records say of each reason (its specification groups the four consumer reasons): the page
    // does not explain further than that. A reason not listed here is named and nothing more.
    const consumer = { 'path-count': ', here a count of paths', 'full-enumeration': '', 'ordered-cap': '', 'path-consumer': '' };
    const other = { cost: 'on cost: Relate\'s cost gate priced the clause as bound by its output', 'nfa-shape': 'on the shape of the pattern: it does not compile to the frontier\'s automaton (an untyped hop, for example)', conjunct: 'on a WHERE condition outside what the frontier can carry' };
    const r = op.frontierDecline;
    const text = r in consumer
      ? `The frontier rung declined with the reason ${r}: one of the reasons Relate gives when what consumes the pattern needs every row or the whole multiset of paths${consumer[r]}.`
      : r in other ? `The frontier rung declined ${other[r]}.` : `The frontier rung declined, and Relate gives the reason as ${r}.`;
    out.push({ ...DECLINES, text });
  }
  return out;
}

/**
 * How Relate ran each pattern of a profiled plan, as one line in the page's own words: the rung that served it
 * and that rung's counters, from the fields the plan has (kernel.rung, hops, frontier.edge_visits,
 * frontier.levels, kernel.hops, frontier_decline). Null for a plan that was not run, or that names no rung.
 */
export function whatRan(plan) {
  if (!plan?.root) return null;
  const model = planModel(plan);
  const ran = model.operators.filter((op) => op.kernel);
  if (!model.profiled || !ran.length) return null;
  const said = ran.map((op) => {
    const counters = Object.fromEntries(op.counters), frontier = Object.fromEntries(op.frontier);
    const how = op.kernel === 'walker' ? `the per-row walker ran the pattern${counters.hops ? `, in ${number(counters.hops)} hop expansions` : ''}`
      : op.kernel === 'frontier-nfa' ? `the frontier rung ran the pattern${frontier.edge_visits ? `, with ${number(frontier.edge_visits)} edge visits${frontier.levels ? ` in ${number(frontier.levels)} levels` : ''}` : ''}`
        : op.kernel === 'chain' ? `the chain rung ran the pattern${op.kernelHops ? `, as ${number(op.kernelHops)} fixed hops` : ''}`
          : `the rung ${op.kernel} ran the pattern`;
    return `${ran.length > 1 ? `operator #${op.id}: ` : ''}${how}${op.frontierDecline ? ` (the frontier rung declined: ${op.frontierDecline})` : ''}`;
  });
  return `What Relate did, from its plan: ${said.join('; ')}.`;
}

/** True when every notice of an envelope sits on the operator its `operator_id` names. */
export function noticesAgree(model, notifications) {
  return (notifications ?? []).every((n) => model.operators[n.operator_id]?.warnings.some((w) => w.code === n.code && w.description === n.description));
}
