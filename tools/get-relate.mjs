// Downloads the pinned Relate binary for this platform into tools/bin/ and checks its SHA-256.
//
//   node tools/get-relate.mjs            prints the path of the binary
//   node tools/get-relate.mjs --github   also writes HOPBYHOP_RELATE=<path> to $GITHUB_ENV
//
// The version and the hashes are in tools/relate-releases.json. A file that is already there and has the pinned
// hash is not downloaded again; a file with any other hash is refused and removed.
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pinnedBinaryPath, platformKey, releases } from './relate.mjs';

const asset = releases.platforms[platformKey()];
const target = pinnedBinaryPath();
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

if (!existsSync(target) || sha256(target) !== asset.sha256) {
  mkdirSync(path.dirname(target), { recursive: true });
  const url = releases.baseUrl + asset.asset;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
  const part = target + '.download';
  writeFileSync(part, Buffer.from(await response.arrayBuffer()));
  const got = sha256(part);
  if (got !== asset.sha256) { rmSync(part); throw new Error(`The downloaded Relate binary failed the pinned SHA-256 check: got ${got}, expected ${asset.sha256}.`); }
  renameSync(part, target);
}
if (process.platform !== 'win32') chmodSync(target, 0o755);
if (process.argv.includes('--github')) {
  if (!process.env.GITHUB_ENV) throw new Error('GITHUB_ENV is not defined.');
  appendFileSync(process.env.GITHUB_ENV, `HOPBYHOP_RELATE=${target}\n`);
}
console.error(`Relate ${releases.version}, ${platformKey()}, SHA-256 ${asset.sha256}`);
console.log(target);
