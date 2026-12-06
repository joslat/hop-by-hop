// The plan model on real plans captured from Relate 1.5.0 (test/fixtures/plans.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cell, ms, number } from '../docs/js/format.js';
import { noticesAgree, planModel, readings, whatRan } from '../docs/js/planmodel.js';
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

test('what the fields say in plain words, each with the decision record it is read from', () => {
  const walker = readings(planModel(plans.walker.plan).operators[1]);
  assert.deepEqual(walker.map((r) => r.adr), ['ADR-0538', 'ADR-0538', 'ADR-0582']);
  assert.match(walker[0].text, /^The per-row walker ran this pattern: it follows paths one at a time, here in 11,880 hop expansions\./);
  // The details name FrontierNfa and the rung is the walker: the page says why that is no contradiction.
  assert.match(walker[1].text, /^The details say strategy: FrontierNfa and kernel\.rung says walker\. The two do not contradict each other: .* kernel\.rung names the one that ran\.$/);
  assert.match(walker[2].text, /declined with the reason path-count: one of the reasons Relate gives when what consumes the pattern needs every row or the whole multiset of paths, here a count of paths\./);
  const frontier = readings(planModel(plans.frontier.plan).operators[1]);
  assert.equal(frontier.length, 1);
  assert.match(frontier[0].text, /^The frontier rung ran this pattern: .* 32,940 edge visits in 4 levels\. Its work is bounded by those pairs, not by the number of paths\.$/);
  for (const r of [...walker, ...frontier]) assert.match(r.url, /^https:\/\/github\.com\/relatedb\/relate\/blob\/main\/docs\/adr\/\d{4}-/);
  // An operator that ran no pattern gets no sentence; a reason the page does not know is repeated, not explained.
  assert.deepEqual(readings(planModel(plans.walker.plan).operators[0]), []);
  const odd = planModel(plans.walker.plan).operators[1]; odd.frontierDecline = 'something-new'; odd.kernel = 'hub-star';
  assert.deepEqual(readings(odd).map((r) => r.text).slice(-1), ['The frontier rung declined, and Relate gives the reason as something-new.']);
  // Where the details and the rung agree, or the details name no strategy of that kind, nothing is said about it.
  assert.ok(!frontier.some((r) => /do not contradict/.test(r.text)));
  const plain = planModel(plans.walker.plan).operators[1]; plain.details = '(:Airport)-[:ROUTE]->(b), strategy: MorselPipeline';
  assert.ok(!readings(plain).some((r) => /do not contradict/.test(r.text)));
});

test('what Relate did, in one line, from the fields of a profiled plan', () => {
  assert.equal(whatRan(plans.walker.plan), 'What Relate did, from its plan: the per-row walker ran the pattern, in 11,880 hop expansions (the frontier rung declined: path-count).');
  assert.equal(whatRan(plans.frontier.plan), 'What Relate did, from its plan: the frontier rung ran the pattern, with 32,940 edge visits in 4 levels.');
  // A plan that was only explained says nothing about a rung, and neither does a plan with no pattern.
  assert.equal(whatRan(plans.openingExplained.plan), null);
  assert.equal(whatRan(plans.createExplained.plan), null);
  assert.equal(whatRan(null), null);
  // A rung the page has no words for is named as Relate names it; a counter that is absent is not invented.
  const odd = structuredClone(plans.walker.plan); odd.root.children[0].actual.kernel = { rung: 'hub-star', hops: null }; odd.root.children[0].actual.frontier_decline = null;
  assert.equal(whatRan(odd), 'What Relate did, from its plan: the rung hub-star ran the pattern.');
  const bare = structuredClone(plans.walker.plan); bare.root.children[0].actual.hops = 0;
  assert.match(whatRan(bare), /the per-row walker ran the pattern \(the frontier rung declined/);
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

test('a subquery is not known to be read-only: its body is not in the plan', () => {
  // As Relate 1.5.0 plans MATCH (a)-[:ROUTE]->(b) CALL { WITH b SET b.flag = 1 RETURN 1 AS one } RETURN b.name.
  const op = (operator, children = []) => ({ operator, details: '', children, warnings: [] });
  const model = planModel({ schema: 'relate.plan/v1', profiled: false, root: op('ProduceResults', [op('CallSubquery', [op('Expand')])]) });
  assert.deepEqual([model.readOnly, model.unknownOperators], [false, ['CallSubquery']]);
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
