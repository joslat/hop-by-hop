// What is said about one run and about two runs, on plans captured from Relate 1.5.0.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { differences, facts, firstLine, heaviest, median, remedyOutcome, show } from '../docs/js/runs.js';

const plans = JSON.parse(readFileSync(new URL('./fixtures/plans.json', import.meta.url), 'utf8'));
/** A run record as the pipeline makes it, from a captured envelope. */
const record = (env, extra = {}) => ({ status: 'ok', statement: env.plan.statement, profile: { ...env, execute_ms: 10, elapsed_ms: 11, plan_cache: 'miss' }, explain: null, rowsTotal: env.rows.length, lens: null, ...extra });

test('the median', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test('the operator with the most time, and the facts of a run', () => {
  const walker = record(plans.walker);
  assert.equal(heaviest(walker).operator, 'Expand');
  const f = new Map(facts(walker));
  assert.equal(f.get('operators'), 'EagerAggregation > Expand');
  assert.equal(f.get('kernel.rung'), 'walker');
  assert.equal(f.get('frontier_decline'), 'path-count');
  assert.equal(f.get('hops'), 11880);
  assert.equal(f.get('its actual rows'), 11880);
  assert.equal(f.get('frontier.edge_visits'), null);
  assert.equal(f.get('notices'), 'Missing index');
  assert.equal(heaviest({ status: 'explained', profile: null }), null);
});

test('two ways of asking, side by side: what differs is marked', () => {
  const rows = differences(record(plans.walker), record(plans.frontier));
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.deepEqual([by['kernel.rung'].a, by['kernel.rung'].b, by['kernel.rung'].differs], ['walker', 'frontier-nfa', true]);
  assert.deepEqual([by['frontier.edge_visits'].a, by['frontier.edge_visits'].b], [null, 32940]);
  assert.deepEqual([by.hops.a, by.hops.b], [11880, null]);
  assert.equal(by.operators.differs, false);
  assert.equal(by['operator with the most time'].differs, false);
  assert.ok(!('paths lit' in by), 'a label neither run has a value for is left out');
});

test('fused operators are not listed twice in the operators of a plan', () => {
  assert.equal(new Map(facts(record(plans.fused))).get('operators'), 'EagerAggregation > NodeIndexSeek');
});

test('a remedy that changes the plan and not the time is said as it fell', () => {
  const before = record(plans.walker, { repeats: [135, 150, 141, 138, 160] });
  const after = record(plans.fused, { repeats: [138, 139, 152, 144, 137] });
  const outcome = remedyOutcome(before, after);
  assert.equal(outcome.planChanged, true);
  assert.equal(outcome.overlap, true);
  assert.deepEqual([outcome.medianBefore, outcome.medianAfter], [141, 139]);
  assert.match(outcome.text, /^The plan changed: EagerAggregation > Expand became EagerAggregation > NodeIndexSeek\./);
  assert.match(outcome.text, /median of 5 runs before and 5 after: 141\.0 ms and 139\.0 ms/);
  assert.match(outcome.text, /overlap .* so the time did not change measurably here\.$/);
});

test('a remedy that makes every run faster, or slower, is said as it fell', () => {
  const faster = remedyOutcome(record(plans.walker, { repeats: [100, 110, 105] }), record(plans.fused, { repeats: [10, 11, 12] }));
  assert.equal(faster.overlap, false);
  assert.match(faster.text, /Every run after was faster than every run before .*: 9\.5 times faster by the medians\.$/);
  const slower = remedyOutcome(record(plans.walker, { repeats: [10, 11, 12] }), record(plans.walker, { repeats: [20, 22, 24] }));
  assert.match(slower.text, /^The plan did not change\./);
  assert.match(slower.text, /Every run after was slower .*: 2\.0 times slower by the medians\.$/);
});

test('how a fact is written', () => {
  assert.equal(show('execute_ms', 47.66), '47.7 ms');
  assert.equal(show('hops', 856757), '856,757');
  assert.equal(show('kernel.rung', null), '—');
  assert.equal(firstLine("MATCH (a)\nRETURN a"), 'MATCH (a)');
  assert.equal(firstLine('x'.repeat(90)).length, 68);
});
