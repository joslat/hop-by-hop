// The parameters of a statement, as the person writes them: a JSON object, or nothing. No access to the document.

/**
 * @returns { ok: true, params }    params: the object, or null when the box is empty or holds {}
 *       or { ok: false, why }      the text is not JSON, or is JSON that is not an object
 */
export function parseParams(text) {
  if (!String(text ?? '').trim()) return { ok: true, params: null };
  let value;
  try { value = JSON.parse(text); } catch (error) { return { ok: false, why: `The parameters are not JSON: ${error.message}` }; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, why: 'The parameters must be a JSON object, such as {"from": "ZRH"}.' };
  return { ok: true, params: Object.keys(value).length ? value : null };
}

/** Parameters as the text of the box: one line of JSON; nothing for none. */
export const paramsText = (params) => (params && Object.keys(params).length ? JSON.stringify(params) : '');

/** Parameters in a few characters, for a run's card. */
export function paramsBrief(params, most = 48) {
  const text = paramsText(params);
  return text.length > most ? text.slice(0, most - 1) + '…' : text;
}
