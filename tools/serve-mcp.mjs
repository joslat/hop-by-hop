// Starts Relate's own MCP server on the committed store, read-only, on standard input and output.
//
//   node tools/serve-mcp.mjs [--relate <path>] [--store demo/flights.rl]
//
// It is what .mcp.json runs, so that a coding agent opened in this folder can query the store. This script adds
// nothing to the server: it finds the Relate binary (HOPBYHOP_RELATE, tools/bin, or `relate` on the PATH) and
// hands it the terminal. The server is Relate's; its tools are read_cypher and get_schema, and it refuses writes.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { findRelate, root } from './relate.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const store = path.resolve(root, args.store || 'demo/flights.rl');
const child = spawn(findRelate(args.relate), ['serve', '-d', store, '--read-only', '--mcp', 'stdio'], { cwd: root, stdio: 'inherit', windowsHide: true });
child.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
