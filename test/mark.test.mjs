// The mark: its three hops have the colours the map gives hops 1 to 3, in the header, in the small mark and in
// docs/img/logo.svg; the header draws the shapes of docs/img/logo.svg.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RAMP } from '../docs/js/palette.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const css = read('docs/css/site.css'), html = read('docs/index.html'), svg = read('docs/img/logo.svg');
const header = /<svg class="logo"[\s\S]*?<\/svg>/.exec(html)[0];

test('the header mark colours hops 1 to 3 as the map does, in the light and the dark scheme', () => {
  for (const i of [0, 1, 2]) {
    const rule = new RegExp(`\\.logo \\.a${i + 1} \\{ stroke: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\); \\}`).exec(css);
    assert.ok(rule, `.logo .a${i + 1} has a light and a dark stroke`);
    assert.deepEqual([rule[1], rule[2]], [RAMP.light[i], RAMP.dark[i]]);
  }
});

test('the small mark has three hops, in the map\'s colours for hops 1 to 3 on its dark square', () => {
  const icon = decodeURIComponent(/<link rel="icon" href="data:image\/svg\+xml,([^"]+)">/.exec(html)[1]);
  assert.deepEqual([...icon.matchAll(/<path [^>]*stroke='(#[0-9a-f]{6})'/g)].map((m) => m[1]), RAMP.dark.slice(0, 3));
  assert.equal([...icon.matchAll(/<circle /g)].length, 4);
});

test('docs/img/logo.svg leaves the hop colours to be filled, and says which they are', () => {
  assert.deepEqual([...svg.matchAll(/stroke="(HOP\d)"/g)].map((m) => m[1]), ['HOP1', 'HOP2', 'HOP3']);
  for (const colour of [...RAMP.dark.slice(0, 3), ...RAMP.light.slice(0, 3)]) assert.ok(svg.includes(colour), `the comment names ${colour}`);
});

test('the header draws the shapes of docs/img/logo.svg', () => {
  const shapes = (text) => [...text.matchAll(/<(path|circle|ellipse)\b([^>]*)\/>/g)].map(([, tag, attrs]) =>
    `${tag} ${[...attrs.matchAll(/\b(d|cx|cy|r|rx|ry|transform)="([^"]*)"/g)].map(([, k, v]) => `${k}=${v}`).join(' ')}`);
  const rabbit = (text) => /<g [^>]*transform="([^"]+)"/.exec(text)[1];
  assert.deepEqual(shapes(header), shapes(svg));
  assert.equal(rabbit(header), rabbit(svg));
});
