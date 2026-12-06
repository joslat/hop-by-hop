// The address fragment that carries a question.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, encode, MAX_PARAMS, MAX_SCRIPT, MAX_STATEMENT } from '../docs/js/address.js';

const NONE = { dataset: null, statement: null, example: null, script: null, params: null };

test('a statement survives the address, whatever it contains', () => {
  for (const statement of [
    "MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)\nRETURN length(p) AS flights, count(*) AS airports\nORDER BY flights",
    "MATCH (a:Airport {name: 'Zürich Airport'}) RETURN a // 100% & more = #1 ?",
    'MATCH (a) RETURN "東京" AS city, \'🛫\' AS sign',
    '',
  ]) {
    const fragment = encode({ dataset: 'flights', statement });
    assert.match(fragment, /^#d=flights&q=[A-Za-z0-9_-]*$/);
    assert.deepEqual(decode(fragment), { ...NONE, dataset: 'flights', statement });
  }
});

test('an example is carried by its number', () => {
  assert.equal(encode({ dataset: 'flights', example: 3 }), '#d=flights&e=3');
  assert.deepEqual(decode('#d=flights&e=3'), { ...NONE, dataset: 'flights', example: 3 });
  assert.deepEqual(decode('d=flights&e=3'), { ...NONE, dataset: 'flights', example: 3 });
});

test('what cannot be read is left out, not guessed', () => {
  assert.deepEqual(decode(''), NONE);
  assert.deepEqual(decode('#q=%%%&d=flights'), { ...NONE, dataset: 'flights' });
  assert.deepEqual(decode('#e=abc&x=1&=2&novalue'), NONE);
  assert.deepEqual(decode('#q=_w'), NONE);   // not UTF-8
  assert.deepEqual(decode('#s=_w&p=%%%'), NONE);
  assert.equal(encode({ dataset: 'flights', statement: 'x'.repeat(MAX_STATEMENT + 1) }), null);
  assert.equal(decode(encode({ dataset: 'a b&c', statement: 'RETURN 1' })).dataset, 'a b&c');
});

test('the script of your own graph and the parameters of a statement travel too', () => {
  const script = "// two nodes; a line\nCREATE (:Thing {name: 'a; b'});\nCREATE (:Thing {name: 'Zürich 東京'})";
  const statement = 'MATCH p = (a)-[]->{1,3}(b) WHERE id(a) = $from RETURN count(*)', params = '{"from": 3, "name": "Zürich"}';
  const fragment = encode({ dataset: 'own', script, statement, params });
  assert.match(fragment, /^#d=own&s=[A-Za-z0-9_-]+&q=[A-Za-z0-9_-]+&p=[A-Za-z0-9_-]+$/);
  assert.deepEqual(decode(fragment), { dataset: 'own', statement, example: null, script, params });
  // An example by its number, with a script; no script and no parameters add nothing to the address.
  assert.deepEqual(decode(encode({ dataset: 'own', script, example: 2 })), { ...NONE, dataset: 'own', script, example: 2 });
  assert.equal(encode({ dataset: 'flights', example: 3, script: '', params: '' }), '#d=flights&e=3');
  assert.equal(encode({ dataset: 'flights', example: 3, script: null, params: null }), '#d=flights&e=3');
  // What is too long is not carried at all, and the page says so; nothing is cut short.
  assert.equal(encode({ dataset: 'own', script: 'x'.repeat(MAX_SCRIPT + 1), statement: 'RETURN 1' }), null);
  assert.equal(encode({ dataset: 'flights', statement: 'RETURN $x', params: 'x'.repeat(MAX_PARAMS + 1) }), null);
  assert.notEqual(encode({ dataset: 'own', script: 'x'.repeat(MAX_SCRIPT), statement: 'RETURN 1' }), null);
});
