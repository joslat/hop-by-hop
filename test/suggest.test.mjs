// The page's own suggestion for a statement that counts paths, and the colours of the hops.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HOP_STEPS, hopColorIn, RAMP, SURFACE } from '../docs/js/palette.js';
import { suggestDistinctEnds } from '../docs/js/suggest.js';

const plans = JSON.parse(readFileSync(new URL('./fixtures/plans.json', import.meta.url), 'utf8'));
// plans.walker: count(*) over a quantified pattern; its Expand has frontier_decline path-count.
const declined = plans.walker.plan;
const offered = (statement, plan = declined) => suggestDistinctEnds(statement, plan)?.statement ?? null;

test('a count of paths that made the frontier decline: the count of distinct end nodes is offered', () => {
  const s = suggestDistinctEnds("MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport)\nRETURN count(*) AS paths", declined);
  assert.deepEqual(s, { statement: "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport)\nRETURN count(DISTINCT x) AS distinct_x", endVariable: 'x', counted: 'count(*)' });
  assert.equal(offered('MATCH (a)-[]->{1,3}(b) RETURN count(*)'), 'MATCH (a)-[]->{1,3}(b) RETURN count(DISTINCT b) AS distinct_b');
  assert.equal(offered('PROFILE match (a)-[:R]->+(b) where a.n = 1 return COUNT( * ) as n;'), 'match (a)-[:R]->+(b) where a.n = 1 RETURN count(DISTINCT b) AS distinct_b');
});

test('a path that was named only to be counted is dropped; one that is used elsewhere stays', () => {
  const named = suggestDistinctEnds("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)\nRETURN count(p) AS paths", declined);
  assert.deepEqual([named.statement, named.counted], ["MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)\nRETURN count(DISTINCT x) AS distinct_x", 'count(p)']);
  assert.equal(offered('MATCH p = (a)-[:R]->{1,2}(x) WHERE length(p) > 1 RETURN count(p)'), 'MATCH p = (a)-[:R]->{1,2}(x) WHERE length(p) > 1 RETURN count(DISTINCT x) AS distinct_x');
  assert.equal(offered('MATCH p = (a)-[:R]->{1,2}(x) RETURN count(*)'), 'MATCH (a)-[:R]->{1,2}(x) RETURN count(DISTINCT x) AS distinct_x');
});

test('a string or a property map in the pattern does not mislead it', () => {
  assert.equal(offered("MATCH (:A {iata: ')-[x'})-[:R]->{1,3}(x:A {name: 'a (b)'}) RETURN count(*)"), "MATCH (:A {iata: ')-[x'})-[:R]->{1,3}(x:A {name: 'a (b)'}) RETURN count(DISTINCT x) AS distinct_x");
});

test('when anything is in doubt, nothing is offered', () => {
  // The plan: not run, the frontier did not decline, it declined for another reason, or two patterns ran.
  assert.equal(offered('MATCH (a)-[]->{1,3}(b) RETURN count(*)', plans.openingExplained.plan), null);
  assert.equal(offered('MATCH (a)-[]->{1,3}(b) RETURN count(*)', plans.frontier.plan), null);
  const other = structuredClone(declined); other.root.children[0].actual.frontier_decline = 'cost';
  assert.equal(offered('MATCH (a)-[]->{1,3}(b) RETURN count(*)', other), null);
  assert.equal(offered('MATCH (a)-[]->{1,3}(b) RETURN count(*)', plans.twoNotices.plan), null);
  assert.equal(offered('MATCH (a)-[]->{1,3}(b) RETURN count(*)', null), null);
  // The RETURN: more than the count, another count, a count that is already distinct, something after it.
  for (const statement of [
    'MATCH p = (a)-[:R]->+(x) RETURN length(p) AS hops, count(*) AS paths ORDER BY hops',
    'MATCH (a)-[:R]->{1,3}(x) RETURN count(x)',
    'MATCH (a)-[:R]->{1,3}(x) RETURN count(DISTINCT x)',
    'MATCH (a)-[:R]->{1,3}(x) RETURN count(*) AS paths LIMIT 1',
    'MATCH (a)-[:R]->{1,3}(x) RETURN count(*) + 1',
    'MATCH p = (a)-[:R]->{1,3}(x) RETURN count(q)',
    // The pattern: no variable on the last node, the same node at both ends, two patterns, a function, a group.
    'MATCH (a)-[:R]->{1,3}(:A) RETURN count(*)',
    'MATCH (a)-[:R]->{1,3}() RETURN count(*)',
    'MATCH p = (z:A)-[:R]->{3}(z) RETURN count(p)',
    'MATCH (a:A), (a)-[:R]->{1,3}(x) RETURN count(*)',
    'MATCH p = shortestPath((a:A)-[*]->(x)) RETURN count(p)',
    'MATCH ((a)-[:R]->(b)){1,3} RETURN count(*)',
    // The statement: another clause, a second MATCH, a comment, a union, nothing at all.
    'MATCH (a)-[:R]->{1,3}(x) WITH x RETURN count(*)',
    'MATCH (a:A) MATCH (a)-[:R]->{1,3}(x) RETURN count(*)',
    'OPTIONAL MATCH (a)-[:R]->{1,3}(x) RETURN count(*)',
    'MATCH (a)-[:R]->{1,3}(x) // paths\nRETURN count(*)',
    'MATCH (a)-[:R]->(x) RETURN count(*) UNION MATCH (a)-[:S]->(x) RETURN count(*)',
    'UNWIND [1] AS i MATCH (a)-[:R]->{1,3}(x) RETURN count(*)',
    '',
  ]) assert.equal(offered(statement), null, statement);
});

// ---- The hop colours, computed: contrast against the map's surface, lightness in one direction, and every pair
// of steps apart for full colour vision and for the three common colour-vision deficiencies.
// sRGB and WCAG 2 relative luminance; OKLab (B. Ottosson, 2020); the simulation matrices of Machado, Oliveira
// and Fernandes, "A Physiologically-based Model for Simulation of Color Vision Deficiency" (2009), severity 1.0.
const MACHADO = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const luminance = (hex) => { const [r, g, b] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const oklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
};
const seen = (hex, kind) => (kind === 'normal' ? linear(hex) : MACHADO[kind].map((row) => Math.max(0, Math.min(1, row[0] * linear(hex)[0] + row[1] * linear(hex)[1] + row[2] * linear(hex)[2]))));
const apart = (a, b, kind) => { const p = oklab(seen(a, kind)), q = oklab(seen(b, kind)); return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('the hop colours: five steps a scheme, hops 5 and later share the last', () => {
  assert.equal(HOP_STEPS, 5);
  for (const scheme of ['light', 'dark']) {
    assert.equal(RAMP[scheme].length, 5);
    assert.equal(new Set(RAMP[scheme]).size, 5);
    assert.equal(hopColorIn(scheme, 1), RAMP[scheme][0]);
    assert.equal(hopColorIn(scheme, 5), RAMP[scheme][4]);
    assert.equal(hopColorIn(scheme, 9), RAMP[scheme][4]);
    assert.equal(hopColorIn(scheme, 0), RAMP[scheme][0]);
  }
});

test('each hop colour is at least 3:1 against the map\'s surface, and hop 1 is the strongest', () => {
  for (const scheme of ['light', 'dark']) {
    const ratios = RAMP[scheme].map((c) => contrast(c, SURFACE[scheme]));
    for (const ratio of ratios) assert.ok(ratio >= 3, `${scheme}: ${ratios.map((r) => r.toFixed(2)).join(', ')}`);
    assert.deepEqual(ratios, [...ratios].sort((a, b) => b - a), `${scheme}: the contrast falls from hop 1 to hop 5`);
  }
});

test('the lightness of the hop colours changes in one direction, by a step that can be seen', () => {
  for (const scheme of ['light', 'dark']) {
    const L = RAMP[scheme].map((c) => oklab(linear(c))[0]);
    const steps = L.slice(1).map((l, i) => (scheme === 'light' ? l - L[i] : L[i] - l));
    for (const step of steps) assert.ok(step >= 0.06, `${scheme}: lightness ${L.map((l) => l.toFixed(2)).join(', ')}`);
  }
});

test('every pair of hop colours can be told apart, with full colour vision and with each common deficiency', () => {
  for (const scheme of ['light', 'dark']) {
    for (const kind of ['normal', 'protan', 'deutan', 'tritan']) {
      let worst = Infinity;
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) worst = Math.min(worst, apart(RAMP[scheme][i], RAMP[scheme][j], kind));
      // OKLab distance times 100: at least 15 for full colour vision, at least 8 under a simulated deficiency.
      assert.ok(worst >= (kind === 'normal' ? 15 : 8), `${scheme}, ${kind}: the closest pair is ${worst.toFixed(1)} apart`);
    }
  }
});
