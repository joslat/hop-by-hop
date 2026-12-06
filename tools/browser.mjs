// Starts the headless browser for the scripts that photograph or film the page, and makes sure it ends.
//
// A browser a script started must not outlive the script. If a script is ended from outside (a time limit, a
// closed terminal), its browser can be left running, and a page with Relate's WebAssembly build in it keeps a
// processor core busy. So: before starting one, browsers that an earlier script of ours left behind are ended
// (Windows only, and only those whose own parent is gone); the browser is ended when the script exits, however
// it exits; and profile folders older than an hour are removed.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const USUAL = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

/** The path of a Chrome or Edge to use: the one given, CHROME, or one in its usual place; null if none. */
export function findBrowser(explicit) {
  return [explicit, process.env.CHROME, ...USUAL].filter(Boolean).find((p) => existsSync(p)) ?? null;
}

/** Ends headless browsers left behind by a script of ours that was itself ended. Returns how many. */
export function endLeftBehind() {
  let ended = 0;
  if (process.platform === 'win32') {
    const script = "$all = Get-CimInstance Win32_Process; $alive = @{}; foreach ($p in $all) { $alive[[int]$p.ProcessId] = 1 }; " +
      "$left = @($all | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -match 'puppeteer_dev_chrome_profile|hop-by-hop-chrome-' -and $_.CommandLine -notmatch '--type=' -and -not $alive.ContainsKey([int]$_.ParentProcessId) }); " +
      "foreach ($p in $left) { taskkill /F /T /PID $p.ProcessId 2>$null | Out-Null }; $left.Count";
    try { ended = Number(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 30000, windowsHide: true }).trim()) || 0; } catch { ended = 0; }
  }
  // Profile folders of browsers that are long gone.
  try {
    for (const name of readdirSync(os.tmpdir())) {
      if (!name.startsWith('puppeteer_dev_chrome_profile-') && !name.startsWith('hop-by-hop-chrome-')) continue;
      const folder = path.join(os.tmpdir(), name);
      if (Date.now() - statSync(folder).mtimeMs > 3600e3) rmSync(folder, { recursive: true, force: true });
    }
  } catch { /* a folder in use stays */ }
  return ended;
}

/**
 * Starts a headless browser. Returns it with quit(), which closes it and then ends its process if it is still
 * there. The process is also ended when this script exits for any reason.
 */
export async function launchBrowser({ chrome, args = [] } = {}) {
  const executablePath = findBrowser(chrome);
  if (!executablePath) throw new Error('No Chrome or Edge found. Give --chrome <path>, or set CHROME.');
  const ended = endLeftBehind();
  if (ended) console.error(`ended ${ended} headless browser${ended === 1 ? '' : 's'} left behind by an earlier run`);
  const browser = await puppeteer.launch({ executablePath, headless: true, args: [...args, ...(process.env.HOPBYHOP_CHROME_ARGS ?? '').split(/\s+/).filter(Boolean)] });
  const child = browser.process();
  const end = () => { try { if (child && child.exitCode === null) child.kill(); } catch { /* already gone */ } };
  process.once('exit', end);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => { end(); process.exit(1); });
  const quit = async () => { await browser.close().catch(() => {}); end(); };
  return { browser, quit, executablePath };
}
