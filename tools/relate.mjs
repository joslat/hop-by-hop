// Finds the pinned Relate binary and runs it. Used by the store build, the checks and the workflow.
//
// The binary is looked for, in this order: the --relate argument, the environment variable HOPBYHOP_RELATE,
// tools/bin/<asset name for this platform> (where tools/get-relate.mjs puts it), then `relate` on the PATH.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const releases = JSON.parse(readFileSync(path.join(root, 'tools/relate-releases.json'), 'utf8'));

export function platformKey() {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
  const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
  if (!os || !arch) throw new Error(`No pinned Relate binary for ${process.platform} ${process.arch}.`);
  return `${os}-${arch}`;
}

export function pinnedBinaryPath() {
  const asset = releases.platforms[platformKey()];
  if (!asset) throw new Error(`Relate ${releases.version} has no pinned binary for ${platformKey()}.`);
  return path.join(root, 'tools/bin', asset.asset);
}

export function findRelate(explicit) {
  const candidates = [explicit, process.env.HOPBYHOP_RELATE, pinnedBinaryPath()].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  const probe = spawnSync('relate', ['--version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'relate';
  throw new Error(`Relate was not found. Run: node tools/get-relate.mjs   (looked at ${candidates.join(', ')} and the PATH)`);
}

/**
 * Runs `relate` with the given arguments and returns { status, stdout, stderr }.
 * The run has a time limit and the output is read whole: on Windows an early Relate release sometimes printed
 * its answer and did not exit, so a caller accepts the output only if it is complete (see jsonLines).
 */
export function relate(binary, args, { input, timeoutMs = 120000 } = {}) {
  const r = spawnSync(binary, args, { cwd: root, input, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1 << 30, windowsHide: true });
  if (r.error && r.error.code !== 'ETIMEDOUT') throw r.error;
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', timedOut: r.error?.code === 'ETIMEDOUT' };
}

/** The JSON objects in an output, one per line that starts with "{"; throws if a line is not complete JSON. */
export function jsonLines(stdout) {
  return stdout.split(/\r?\n/).filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
}
