// What is said about one run and about two runs, on plans captured from Relate 1.5.0.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { differences, engineStopped, facts, firstLine, haltedAt, heaviest, median, remedyOutcome, sameRows, show, stoppedWords, suggestionOutcome } from '../docs/js/runs.js';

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

test('a median of 0 ms gives no ratio', () => {
  const faster = remedyOutcome(record(plans.walker, { repeats: [1, 1, 2, 1, 1] }), record(plans.walker, { repeats: [0, 0, 0, 0, 0] }));
  assert.equal(faster.overlap, false);
  assert.match(faster.text, /Every run after was faster than every run before \(1\.00 ms to 2\.00 ms before, 0 ms to 0 ms after\)\.$/);
  assert.doesNotMatch(faster.text, /Infinity|NaN|times faster/);
  const slower = remedyOutcome(record(plans.walker, { repeats: [0, 0, 0] }), record(plans.walker, { repeats: [1, 2, 3] }));
  assert.match(slower.text, /Every run after was slower than every run before \(0 ms to 0 ms before, 1\.00 ms to 3\.00 ms after\)\.$/);
});

test('paths that were joined into journeys are counted as paths, and the journeys are named', () => {
  const lit = (lens) => new Map(facts(record(plans.walker, { lens }))).get('paths lit');
  assert.equal(lit({ source: 'result', paths: [{ start: 1, rels: [1, 2, 3, 4, 5, 6] }], capped: false, values: 4, joined: 3 }), '4, as 1 journey');
  assert.equal(lit({ source: 'result', paths: [{ start: 1, rels: [1] }, { start: 2, rels: [2] }], capped: false, values: 2, joined: 0 }), '2');
  assert.equal(lit({ source: 'statement', paths: [{ start: 1, rels: [1] }], capped: true }), '1 (the cap)');
});

test('how a run that did not end, or that the person stopped, is named', () => {
  const stopped = (reason) => ({ status: 'stopped', stopped: { status: 'stopped', reason, afterMs: 2340, limitMs: 20000, message: 'Maximum call stack size exceeded' } });
  assert.deepEqual([engineStopped(stopped('trap')), engineStopped(stopped('limit')), engineStopped(stopped('stop')), engineStopped({ status: 'ok' })], [true, false, false, false]);
  assert.equal(stoppedWords(stopped('trap')), "Relate's engine stopped after 2.3 s");
  assert.equal(stoppedWords(stopped('limit')), 'stopped after 2.3 s');
  assert.equal(haltedAt({ halted: 'repeat' }), 'while the statement was being run again');
  assert.equal(haltedAt({ halted: null }), null);
});

test('the page\'s suggestion run as B: two different questions, said from the two records', () => {
  const a = record(plans.walker, { id: 7, rowsTotal: 1 }), b = record(plans.frontier, { id: 8, rowsTotal: 1 });
  a.profile.rows = [{ paths: 856757 }]; a.profile.execute_ms = 9840; b.profile.rows = [{ distinct_x: 2792 }]; b.profile.execute_ms = 17;
  assert.equal(suggestionOutcome(a, b).text, 'Two different questions, so this is not a before and after. Run 7 (A) counted paths: 856,757. Run 8 (B) counted the distinct nodes at the ends of those paths: 2,792. A: kernel.rung walker, execute_ms 9.84 s. B: kernel.rung frontier-nfa, execute_ms 17.0 ms.');
  // A run that was stopped has no number and no rung: neither is made up.
  const stopped = { id: 9, status: 'stopped', stopped: { status: 'stopped', reason: 'limit', afterMs: 20010, limitMs: 20000 }, profile: null, rowsTotal: 0 };
  assert.match(suggestionOutcome(a, stopped).text, /Run 9 \(B\) counted the distinct nodes at the ends of those paths\. A: kernel\.rung walker, execute_ms 9\.84 s\. B: stopped after 20\.0 s\.$/);
});

test('a suggestion that keeps the question: said whether the answers are in fact equal, with both times', () => {
  const a = record(plans.fused, { id: 4, rowsTotal: 1 }), b = record(plans.walker, { id: 5, rowsTotal: 1 });
  a.profile.rows = [{ paths: 11880 }]; a.profile.execute_ms = 190.4; b.profile.rows = [{ paths: 11880 }]; b.profile.execute_ms = 31.2;
  assert.deepEqual(suggestionOutcome(a, b, 'unnamed'), { same: true, text: "The same question: run 5 (B) is run 4 (A) without the path's name. Both runs returned 11,880. A: kernel.rung walker, execute_ms 190.4 ms. B: kernel.rung walker, execute_ms 31.2 ms. One run each, in this browser." });
  b.profile.rows = [{ paths: 11879 }];
  const differs = suggestionOutcome(a, b, 'unnamed');
  assert.equal(differs.same, false);
  assert.match(differs.text, /The answers differ: 11,880 and 11,879\./);
});

test('a suggestion that bounds the pattern: said whether the rows were equal', () => {
  const rows = [{ flights: 1, airports: 137 }, { flights: 2, airports: 1418 }];
  const a = record(plans.opening, { id: 1, rowsTotal: 2 }), b = record(plans.opening, { id: 2, rowsTotal: 2 });
  a.profile.rows = rows; b.profile.rows = structuredClone(rows);
  assert.match(suggestionOutcome(a, b, 'bounded').text, /^Another statement: run 2 \(B\) is run 1 \(A\) with the pattern bounded\. The two runs returned the same 2 rows\. A: kernel\.rung walker, execute_ms 10\.0 ms\. B: kernel\.rung walker, execute_ms 10\.0 ms\. One run each, in this browser\.$/);
  b.profile.rows = [rows[0]]; b.rowsTotal = 1;
  assert.match(suggestionOutcome(a, b, 'bounded').text, /The two runs did not return the same rows\./);
  // More rows than the page keeps: it says how many it compared. A run that was stopped cannot be compared.
  const long = record(plans.opening, { id: 3, rowsTotal: 900 }); long.profile.rows = rows;
  const long2 = record(plans.opening, { id: 4, rowsTotal: 900 }); long2.profile.rows = structuredClone(rows);
  assert.deepEqual(sameRows(long, long2), { same: true, total: 900, kept: 2 });
  assert.match(suggestionOutcome(long, long2, 'bounded').text, /returned the same 900 rows \(the first 2 were compared\)/);
  const stopped = { id: 9, status: 'stopped', stopped: { status: 'stopped', reason: 'limit', afterMs: 20010, limitMs: 20000 }, profile: null, rowsTotal: 0 };
  assert.equal(sameRows(a, stopped), null);
  assert.match(suggestionOutcome(a, stopped, 'bounded').text, /One of the two runs did not run to its end, so their answers cannot be compared\. A: .* B: stopped after 20\.0 s\./);
});

test('the parameters of a run are one of its facts, and differ when they differ', () => {
  const a = record(plans.walker, { params: { from: 'ZRH' } }), b = record(plans.walker, { params: { from: 'GKA' } }), c = record(plans.walker, { params: null });
  assert.deepEqual(differences(a, b).find((row) => row.label === 'parameters'), { label: 'parameters', a: '{"from":"ZRH"}', b: '{"from":"GKA"}', differs: true });
  assert.equal(differences(a, a).find((row) => row.label === 'parameters').differs, false);
  assert.equal(differences(c, c).find((row) => row.label === 'parameters'), undefined);
});

test('how a fact is written', () => {
  assert.equal(show('execute_ms', 47.66), '47.7 ms');
  assert.equal(show('hops', 856757), '856,757');
  assert.equal(show('kernel.rung', null), '—');
  assert.equal(firstLine("MATCH (a)\nRETURN a"), 'MATCH (a)');
  assert.equal(firstLine('x'.repeat(90)).length, 68);
});
