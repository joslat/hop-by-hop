// tools/why.mjs: the command line's answer, turned into the envelope the page's modules read.
// The two answers below were recorded from the native Relate 1.5.0 binary on demo/flights.rl with
//   relate query -d demo/flights.rl --read-only --json --max-rows 0 "PROFILE <statement>"
// for example 3 (a count of paths) and example 5 (a count of airports). Times are of that run. The plan table
// (args["string-representation"]) is kept in the first and cut from the second: it repeats the same numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planModel, readings, whatRan } from '../docs/js/planmodel.js';
import { suggestionsFor } from '../docs/js/suggest.js';
import { adapt } from '../tools/why.mjs';

const WALKER = {"data":[{"paths":11880}],"plan":{"args":{"DbHits":0,"Details":"1 item(s), aggregation","ExpressionBuiltBytes":0,"Hops":0,"Id":0,"Memory":29,"MemoryBytes":29,"NeighborWalks":0,"NodeReads":0,"Rows":1,"SeekTimeNs":0,"TimeNs":43100,"WalkTimeNs":0,"planner":"relate","planner-impl":"relate","planner-version":"1.5.0","runtime":"relate","runtime-impl":"relate","runtime-version":"1.5.0","string-representation":"Cypher 5\n\nPlanner relate\n\nRuntime relate\n\nRuntime version 1.5.0\n\nQuery: MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(*) AS paths\nPlan:\n+--------------------+----+---------------------------------------------------------------------------------------------------------------+----------------+-------+-----------+------------+---------+-------+-------+--------+----------------+--------------------------+------------+\n| Operator           | Id | Details                                                                                                       | Estimated Rows | Rows  | Time (ms) | Total (ms) | Db Hits | Nodes | Rels  | Degree | Memory (Bytes) | Expression Built (Bytes) | Est/Actual |\n+--------------------+----+---------------------------------------------------------------------------------------------------------------+----------------+-------+-----------+------------+---------+-------+-------+--------+----------------+--------------------------+------------+\n| + EagerAggregation | 0  | 1 item(s), aggregation                                                                                        | -              | 1     | 0.043     | 18.457     | 0       |       |       |        | 29             | 0                        | -          |\n+--------------------+----+---------------------------------------------------------------------------------------------------------------+----------------+-------+-----------+------------+---------+-------+-------+--------+----------------+--------------------------+------------+\n| | + Expand         | 1  | (:Airport)-[:ROUTE*1..2]->(x:Airport), strategy: FrontierNfa  [kernel walker]  [frontier-declined path-count] | 1              | 11880 | 18.413    | 18.413     | 23761   | 1     | 11880 | 11880  | 0              | 48                       | 0.0x       |\n+--------------------+----+---------------------------------------------------------------------------------------------------------------+----------------+-------+-----------+------------+---------+-------+-------+--------+----------------+--------------------------+------------+","version":"5"},"children":[{"args":{"DbHits":23761,"Details":"(:Airport)-[:ROUTE*1..2]->(x:Airport), strategy: FrontierNfa","EstimateProvenance":"statistic","EstimatedRows":1,"ExpressionBuiltBytes":48,"FrontierDeclineReason":"path-count","Hops":11880,"Id":1,"KernelRung":"walker","MemoryBytes":0,"NeighborWalks":11880,"NodeReads":1,"PatternEngine":"auto","Rows":11880,"SeekTimeNs":2277100,"TimeNs":18413500,"WalkTimeNs":10980100},"identifiers":[],"operatorType":"Expand"}],"identifiers":[],"operatorType":"EagerAggregation"},"notifications":[{"code":"Relate.Notification.Statement.MissingIndex","gql_status":"03C91","severity":"INFORMATION","category":"PERFORMANCE","title":"Missing index","description":"the equality predicate on iata filters :Airport without a range index on (:Airport {iata})","remedy":"CREATE INDEX relate_Airport__iata FOR (n:Airport) ON (n.iata)","operator_id":1}],"timings":{"elapsed_ms":20.0589,"parse_ms":0.4087,"plan_ms":0.21780000000000002,"execute_ms":19.3988,"lex_parse_ms":0.0213,"rewrite_ms":0.0214,"lower_ms":0.1443,"result_generation_ms":0.0033},"planCache":"miss"};
const FRONTIER = {"data":[{"airports":2792}],"plan":{"args":{"DbHits":0,"Details":"1 item(s), aggregation","ExpressionBuiltBytes":0,"Hops":0,"Id":0,"Memory":32,"MemoryBytes":32,"NeighborWalks":0,"NodeReads":0,"Rows":1,"SeekTimeNs":0,"TimeNs":61200,"WalkTimeNs":0,"planner":"relate","planner-impl":"relate","planner-version":"1.5.0","runtime":"relate","runtime-impl":"relate","runtime-version":"1.5.0","version":"5"},"children":[{"args":{"DbHits":32941,"Details":"(:Airport)-[:ROUTE*1..3]->(x:Airport), strategy: FrontierNfa","EstimateProvenance":"statistic","EstimatedRows":2,"ExpressionBuiltBytes":24,"FrontierBudgetFraction":0.000211,"FrontierCells":2792,"FrontierDeclinedExhausted":0,"FrontierEdges":32940,"FrontierEndpoints":2792,"FrontierLevels":4,"FrontierMemoHits":0,"FrontierMemoMisses":1,"FrontierRepresentativeProofs":2791,"FrontierSearchDisproven":0,"FrontierSearchProven":1,"Hops":0,"Id":1,"KernelRung":"frontier-nfa","MemoBytes":2080,"MemoDisabledCount":0,"MemoHits":0,"MemoInserts":1768,"MemoProbes":1768,"MemoRefused":0,"MemoryBytes":0,"NeighborWalks":32940,"NodeReads":1,"PatternEngine":"auto","Rows":2792,"SeekTimeNs":2938200,"StartBackward":false,"StartElement":0,"StartReason":"index-0","TimeNs":12505000,"WalkTimeNs":0},"identifiers":[],"operatorType":"Expand"}],"identifiers":[],"operatorType":"EagerAggregation"},"notifications":[{"code":"Relate.Notification.Statement.MissingIndex","gql_status":"03C91","severity":"INFORMATION","category":"PERFORMANCE","title":"Missing index","description":"the equality predicate on iata filters :Airport without a range index on (:Airport {iata})","remedy":"CREATE INDEX relate_Airport__iata FOR (n:Airport) ON (n.iata)","operator_id":1}],"timings":{"elapsed_ms":14.6063,"parse_ms":0.4557,"plan_ms":0.2636,"execute_ms":13.849,"lex_parse_ms":0.025599999999999998,"rewrite_ms":0.0258,"lower_ms":0.1743,"result_generation_ms":0.0062},"planCache":"miss"};

test("the command line's plan becomes the plan the page reads: operators, rows, own times, rung and decline", () => {
  const { envelope } = adapt(WALKER);
  const model = planModel(envelope.plan);
  assert.equal(model.profiled, true);
  assert.deepEqual(model.operators.map((o) => [o.id, o.operator, o.depth, o.rows]), [[0, 'EagerAggregation', 0, 1], [1, 'Expand', 1, 11880]]);
  const expand = model.operators[1];
  assert.equal(expand.details, '(:Airport)-[:ROUTE*1..2]->(x:Airport), strategy: FrontierNfa');
  assert.deepEqual([expand.kernel, expand.frontierDecline, expand.estimatedRows, expand.estimateProvenance], ['walker', 'path-count', 1, 'statistic']);
  assert.equal(expand.timeMs, 18.4135);                                   // TimeNs 18413500
  assert.equal(Object.fromEntries(expand.counters).hops, 11880);
  assert.equal(Object.fromEntries(expand.counters).db_hits, 23761);
  assert.equal(Object.fromEntries(expand.counters).seek_ms, 2.2771);     // SeekTimeNs 2277100
  // The command line gives no total per operator: it is absent, not invented.
  assert.equal(expand.totalTimeMs, null);
  // A notice sits on the operator its operator_id names, as in the page's plan.
  assert.deepEqual(expand.warnings.map((w) => w.title), ['Missing index']);
  assert.deepEqual(model.operators[0].warnings, []);
});

test("the answer's rows, times and notices are carried as they are", () => {
  const { envelope, unread } = adapt(WALKER);
  assert.deepEqual(envelope.rows, [{ paths: 11880 }]);
  assert.deepEqual([envelope.parse_ms, envelope.plan_ms, envelope.execute_ms, envelope.elapsed_ms, envelope.plan_cache], [0.4087, 0.21780000000000002, 19.3988, 20.0589, 'miss']);
  assert.deepEqual(envelope.notifications.map((n) => [n.title, n.operator_id]), [['Missing index', 1]]);
  assert.equal(envelope.error, null);
  // What the adapter has no place for is named, not dropped in silence.
  assert.deepEqual(unread, ['Memory', 'PatternEngine']);
});

test("the page's sentences come out the same for the command line's plan as for the page's own", () => {
  const walker = adapt(WALKER).envelope, frontier = adapt(FRONTIER).envelope;
  assert.equal(whatRan(walker.plan), 'What Relate did, from its plan: the per-row walker ran the pattern, in 11,880 hop expansions (the frontier rung declined: path-count).');
  assert.equal(whatRan(frontier.plan), 'What Relate did, from its plan: the frontier rung ran the pattern, with 32,940 edge visits in 4 levels.');
  assert.deepEqual(readings(planModel(walker.plan).operators[1]).map((r) => r.adr), ['ADR-0538', 'ADR-0538', 'ADR-0582']);
  assert.match(readings(planModel(frontier.plan).operators[1])[0].text, /32,940 edge visits in 4 levels/);
  const start = planModel(frontier.plan).operators[1].start;
  assert.deepEqual(start, { element: 0, backward: false, reason: 'index-0' });
  // And so does the suggestion: a count of paths on which the frontier declined.
  const offered = suggestionsFor({ statement: "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(*) AS paths", plan: walker.plan, notifications: walker.notifications, lit: null });
  assert.deepEqual(offered.map((s) => [s.kind, s.statement]), [['distinct', "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS distinct_x"]]);
  assert.deepEqual(suggestionsFor({ statement: "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS airports", plan: frontier.plan, notifications: frontier.notifications, lit: null }), []);
});

test('an answer with no plan, or an error, is carried without one', () => {
  assert.equal(adapt({ data: [{ n: 1 }] }).envelope.plan, null);
  assert.equal(adapt({ error: 'syntax error', data: null }).envelope.error, 'syntax error');
  // A plan that was only explained has no rows on its operators: it is not profiled, and says nothing of a rung.
  const explained = adapt({ plan: { operatorType: 'Expand', args: { Details: '(a)-[:R]->(b)', Id: 0, PatternEngine: 'auto' }, children: [] } });
  assert.equal(explained.envelope.plan.profiled, false);
  assert.equal(whatRan(explained.envelope.plan), null);
  assert.deepEqual(explained.unread, ['PatternEngine']);
});
