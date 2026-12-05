// Downloads the two OpenFlights files this project is built from, at the commit pinned in data/source.json,
// into data/raw/ (not committed), and checks each file's SHA-256 against the pinned value.
//
//   node data/fetch-openflights.mjs
//
// The files are data: they are parsed by data/build-data.mjs and nothing in them is ever executed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = JSON.parse(readFileSync(path.join(root, 'data/source.json'), 'utf8'));
const dir = path.join(root, 'data/raw');
mkdirSync(dir, { recursive: true });
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const file of source.files) {
  const target = path.join(dir, file.name);
  if (existsSync(target) && sha256(readFileSync(target)) === file.sha256) { console.log(`have   ${file.name}  ${file.sha256}`); continue; }
  const url = source.baseUrl + file.name;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== file.sha256) throw new Error(`${file.name} is not the pinned file: SHA-256 ${got}, expected ${file.sha256}.`);
  writeFileSync(target, bytes);
  console.log(`fetched ${file.name}  ${got}`);
}
