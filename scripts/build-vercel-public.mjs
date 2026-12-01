import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const marketing = path.join(root, 'marketing');
const workspace = path.join(root, 'site/fact-check');
const output = path.join(root, 'vercel-public');
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', GATEWAY_MARKETING_BASE_PATH: '/marketing' };

if (process.env.GATEWAY_SKIP_INSTALL !== '1') {
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: marketing, env, stdio: 'inherit' });
}
execFileSync('npm', ['run', 'build'], { cwd: marketing, env, stdio: 'inherit' });
const exported = path.join(marketing, 'out');
assert(existsSync(path.join(exported, 'index.html')), 'Marketing export missing');
const html = readFileSync(path.join(exported, 'index.html'), 'utf8');
assert(html.includes('/marketing/_next/'), 'Marketing asset prefix missing');
assert(html.includes('Limitless intelligence.'), 'Marketing homepage missing');
assert(!existsSync(path.join(workspace, 'marketing')), 'Workspace path collision');

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(workspace, output, { recursive: true });
cpSync(exported, path.join(output, 'marketing'), { recursive: true });
function compare(source, target) {
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const a = path.join(source, entry.name), b = path.join(target, entry.name);
    if (entry.isDirectory()) compare(a, b);
    else if (entry.isFile()) assert(readFileSync(a).equals(readFileSync(b)), 'Workspace asset modified: '+entry.name);
    else throw new Error('Unexpected workspace entry: '+entry.name);
  }
}
compare(workspace, output);
console.log('Marketing export staged at /marketing/; all original workspace assets byte-identical.');
