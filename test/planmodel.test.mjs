// The plan model on real plans captured from Relate 1.5.0 (test/fixtures/plans.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cell, ms, number } from '../docs/js/format.js';
import { noticesAgree, planModel } from '../docs/js/planmodel.js';
import { bare } from '../docs/js/pipeline.js';

const plans = JSON.parse(readFileSync(new URL('./fixtures/plans.json', import.meta.url), 'utf8'));

test('operators are numbered parent first, and a notice sits on the operator it names', () => {
  for (const [name, env] of Object.entries(plans)) {
    const model = planModel(env.plan);
    model.operators.forEach((op, i) => assert.equal(op.id, i, `${name}: operator ${i}`));
    for (const op of model.operators) for (const child of op.children) assert.equal(model.operators[child].parent, op.id);
    assert.ok(noticesAgree(model, env.notifications), `${name}: a notice names an operator that does not carry it`);
  }
});

test('the opening example: two operators, the pattern takes the most time', () => {
  const model = planModel(plans.opening.plan);
  assert.deepEqual(model.operators.map((o) => [o.operator, o.depth]), [['EagerAggregation', 0], ['Expand', 1]]);
  assert.equal(model.profiled, true);
  assert.equal(model.mostTime, 1);
  assert.equal(model.operators[1].mostTime, true);
  assert.equal(model.operators[1].rows, 3166);
  assert.equal(model.operators[1].kernel, 'walker');
  assert.deepEqual(model.operators[1].warnings.map((w) => w.title).sort(), ['Missing index', 'Unbounded variable-length pattern']);
  assert.ok(model.operators[1].timeShare > 0.5 && model.operators[1].timeShare <= 1);
  assert.equal(model.readOnly, true);
});

test('an explained plan has no actual numbers and no most-time mark', () => {
  const model = planModel(plans.openingExplained.plan);
  assert.equal(model.profiled, false);
  assert.equal(model.mostTime, null);
  assert.equal(model.totalMs, null);
  for (const op of model.operators) { assert.equal(op.ran, false); assert.equal(op.rows, null); assert.equal(op.timeShare, null); }
});

test('how a pattern ran is kept: the frontier kernel against the walker', () => {
  const frontier = planModel(plans.frontier.plan).operators[1];
  assert.equal(frontier.kernel, 'frontier-nfa');
  assert.equal(Object.fromEntries(frontier.frontier).edge_visits, 32940);
  assert.equal(frontier.rows, 2792);
  assert.equal(frontier.frontierDecline, null);
  const walker = planModel(plans.walker.plan).operators[1];
  assert.equal(walker.kernel, 'walker');
  assert.equal(walker.frontierDecline, 'path-count');
  assert.equal(Object.fromEntries(walker.counters).hops, 11880);
});

test('fused operators point at the operator they were fused into and did not run on their own', () => {
  const model = planModel(plans.fused.plan);
  assert.deepEqual(model.operators.map((o) => o.operator), ['EagerAggregation', 'NodeIndexSeek', 'NodeIndexSeek', 'Expand']);
  assert.deepEqual(model.operators.map((o) => o.fusedInto), [null, null, 1, 1]);
  assert.equal(model.operators[2].ran, false);
  assert.ok(model.operators[2].fusedMetrics);
  assert.equal(model.mostTime, 1);
});

test('a plan that writes is not read-only, and names the operator', () => {
  assert.deepEqual(planModel(plans.createExplained.plan).unknownOperators, ['Create']);
  assert.equal(planModel(plans.createExplained.plan).readOnly, false);
  assert.deepEqual(planModel(plans.indexExplained.plan).unknownOperators, ['CreateIndex']);
  assert.equal(planModel(plans.union.plan).readOnly, true);
  assert.equal(planModel(plans.twoNotices.plan).readOnly, true);
});

test('nothing Relate reported is dropped: an unknown field lands in more', () => {
  const plan = structuredClone(plans.opening.plan);
  plan.root.children[0].something_new = 'x';
  plan.root.children[0].actual.new_counter = 7;
  const more = Object.fromEntries(planModel(plan).operators[1].more);
  assert.equal(more.something_new, 'x');
  assert.equal(more['actual.new_counter'], 7);
});

test('numbers, times and cells are written the same way everywhere', () => {
  assert.equal(number(856757), '856,757');
  assert.equal(number(0.000211), '0.0002');
  assert.equal(ms(0.0484), '0.05 ms');
  assert.equal(ms(47.66), '47.7 ms');
  assert.equal(ms(9839.7), '9.84 s');
  assert.equal(ms(null), 'not reported');
  assert.equal(cell(null), 'null');
  assert.equal(cell([{ kind: 'node', id: 1, labels: ['A'], properties: {} }, { kind: 'relationship', id: 9, type: 'R', start_node: 1, end_node: 2, properties: {} }, { kind: 'node', id: 2, labels: ['A'], properties: {} }]), 'path: 1 relationship, nodes 1 → 2');
});

test('the page adds its own PROFILE or EXPLAIN', () => {
  assert.equal(bare('  profile MATCH (n) RETURN n '), 'MATCH (n) RETURN n');
  assert.equal(bare('EXPLAIN\nMATCH (n) RETURN n'), 'MATCH (n) RETURN n');
  assert.equal(bare('MATCH (profile) RETURN profile'), 'MATCH (profile) RETURN profile');
});
