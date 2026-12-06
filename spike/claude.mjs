// Starts Claude Code with no shell in between, so that every argument reaches it as it is (a shell would read a
// "<" in a prompt as a redirection, or split an argument at a space). Used by the agent spikes.
import { existsSync } from 'node:fs';
import path from 'node:path';

/** The Claude Code executable: CLAUDE_BIN, the one npm installs on Windows, or `claude` on the PATH. */
export function claudeBinary() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const windows = process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  return windows && existsSync(windows) ? windows : 'claude';
}
