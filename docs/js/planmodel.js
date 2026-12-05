// Turns the plan Relate returns with PROFILE or EXPLAIN into a flat list of operators the page can draw.
// Nothing Relate reported is dropped: a field this module does not name ends up in an operator's `more` list.
// No access to the document.

/**
 * Operators that only read, as seen in plans of Relate 1.5.0 (spike 3). The page reruns a statement for the
 * lighting only if every operator of its plan is on this list. The list grows only by an observed plan.
 */
export const READ_OPERATORS = new Set([
  'ProduceResults', 'EagerAggregation', 'Projection', 'Expand', 'Optional(Expand)', 'NodeByLabelScan', 'NodeByLabelSeek',
  'NodeIndexSeek', 'NodeIndexSeekByRange', 'Unwind', 'Union', 'CallSubquery',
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

/** True when every notice of an envelope sits on the operator its `operator_id` names. */
export function noticesAgree(model, notifications) {
  return (notifications ?? []).every((n) => model.operators[n.operator_id]?.warnings.some((w) => w.code === n.code && w.description === n.description));
}
