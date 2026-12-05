// The address fragment that carries a question.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, encode, MAX_STATEMENT } from '../docs/js/address.js';

test('a statement survives the address, whatever it contains', () => {
  for (const statement of [
    "MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)\nRETURN length(p) AS flights, count(*) AS airports\nORDER BY flights",
    "MATCH (a:Airport {name: 'Zürich Airport'}) RETURN a // 100% & more = #1 ?",
    'MATCH (a) RETURN "東京" AS city, \'🛫\' AS sign',
    '',
  ]) {
    const fragment = encode({ dataset: 'flights', statement });
    assert.match(fragment, /^#d=flights&q=[A-Za-z0-9_-]*$/);
    assert.deepEqual(decode(fragment), { dataset: 'flights', statement, example: null });
  }
});

test('an example is carried by its number', () => {
  assert.equal(encode({ dataset: 'flights', example: 3 }), '#d=flights&e=3');
  assert.deepEqual(decode('#d=flights&e=3'), { dataset: 'flights', statement: null, example: 3 });
  assert.deepEqual(decode('d=flights&e=3'), { dataset: 'flights', statement: null, example: 3 });
});

test('what cannot be read is left out, not guessed', () => {
  assert.deepEqual(decode(''), { dataset: null, statement: null, example: null });
  assert.deepEqual(decode('#q=%%%&d=flights'), { dataset: 'flights', statement: null, example: null });
  assert.deepEqual(decode('#e=abc&x=1&=2&novalue'), { dataset: null, statement: null, example: null });
  assert.deepEqual(decode('#q=_w'), { dataset: null, statement: null, example: null });   // not UTF-8
  assert.equal(encode({ dataset: 'flights', statement: 'x'.repeat(MAX_STATEMENT + 1) }), null);
  assert.equal(decode(encode({ dataset: 'a b&c', statement: 'RETURN 1' })).dataset, 'a b&c');
});
