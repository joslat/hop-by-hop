// How numbers are written on the page. No access to the document.

const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fine = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 });

/** A count or other number: 11,880; 0.0002. Anything that is not a number is returned as text. */
export function number(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return String(n);
  return Number.isInteger(n) ? whole.format(n) : fine.format(n);
}

/** Milliseconds as Relate reports them: 0.05 ms, 47.7 ms, 9.84 s. */
export function ms(x) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return 'not reported';
  if (x === 0) return '0 ms';
  if (x < 0.01) return 'under 0.01 ms';
  if (x < 10) return `${x.toFixed(2)} ms`;
  if (x < 1000) return `${x.toFixed(1)} ms`;
  return `${(x / 1000).toFixed(2)} s`;
}

/** A value of a result cell, short enough for a table. */
export function cell(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value) && value.length % 2 === 1 && value.every((x, i) => x && x.kind === (i % 2 ? 'relationship' : 'node'))) {
    const hops = (value.length - 1) / 2;
    return `path: ${hops} ${hops === 1 ? 'relationship' : 'relationships'}, nodes ${value.filter((_, i) => i % 2 === 0).map((n) => n.id).join(' → ')}`;
  }
  if (value.kind === 'node' && Array.isArray(value.labels)) return `(${value.labels.map((l) => ':' + l).join('')} ${JSON.stringify(value.properties)})`;
  if (value.kind === 'relationship' && typeof value.type === 'string') return `[:${value.type} ${JSON.stringify(value.properties)}] ${value.start_node} → ${value.end_node}`;
  return JSON.stringify(value);
}
