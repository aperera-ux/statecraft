// `npm start`: checks that Claude Code is installed and signed in, then runs the game and opens the browser.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const URL = 'http://localhost:5190';
const say = (s = '') => console.log(s);
const bold = (s) => `\x1b[1m${s}\x1b[0m`;

if (!existsSync('node_modules')) {
  say('Installing dependencies (first run only)…');
  if (spawnSync('npm', ['install'], { stdio: 'inherit' }).status !== 0) process.exit(1);
}

function findClaude() {
  try { return execFileSync('/bin/sh', ['-lc', 'command -v claude'], { encoding: 'utf8' }).trim() || null; } catch { /* not on PATH */ }
  const c = [join(homedir(), '.local/bin/claude'), join(homedir(), '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  for (const root of ['.vscode/extensions', '.cursor/extensions']) {
    try { for (const d of readdirSync(join(homedir(), root)).filter((x) => x.startsWith('anthropic.claude-code-')).sort().reverse()) c.push(join(homedir(), root, d, 'resources/native-binary/claude')); } catch { /* none */ }
  }
  return c.find((p) => existsSync(p)) ?? null;
}

const bin = process.env.STATECRAFT_BACKEND === 'api' ? null : findClaude();
if (process.env.STATECRAFT_BACKEND !== 'api') {
  if (!bin) {
    say(bold('\nStatecraft runs on your Claude account through Claude Code, which is not installed yet.'));
    say('Install it by pasting this into Terminal, then run npm start again:\n');
    say('  curl -fsSL https://claude.ai/install.sh | bash\n');
    say('(You need a Claude Pro or Max plan. See https://claude.com/claude-code)');
    process.exit(1);
  }
  let status = {};
  try { status = JSON.parse(execFileSync(bin, ['auth', 'status'], { encoding: 'utf8' })); } catch { /* treat as signed out */ }
  if (!status.loggedIn) {
    say(bold('\nSign in to your Claude account (a browser window will open)…'));
    spawnSync(bin, ['auth', 'login'], { stdio: 'inherit' });
    try { status = JSON.parse(execFileSync(bin, ['auth', 'status'], { encoding: 'utf8' })); } catch { /* still signed out */ }
    if (!status.loggedIn) { say('Not signed in. Run npm start again to retry.'); process.exit(1); }
  }
  say(`Claude: signed in${status.subscriptionType ? ` (${status.subscriptionType} plan)` : ''}.`);
}

say(`Starting Statecraft at ${bold(URL)} … (Ctrl+C to stop)`);
const child = spawn('npm', ['run', 'dev'], { stdio: 'inherit' });
// Open the browser once the web server answers.
const t0 = Date.now();
const poll = setInterval(async () => {
  try {
    const r = await fetch(`${URL}/api/status`);
    if (r.ok) { clearInterval(poll); if (process.platform === 'darwin') spawn('open', [URL]); else if (process.platform === 'linux') spawn('xdg-open', [URL]); }
  } catch { if (Date.now() - t0 > 60_000) clearInterval(poll); }
}, 1000);
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
