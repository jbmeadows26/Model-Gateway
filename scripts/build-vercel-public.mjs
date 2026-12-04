import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const marketing = path.join(root, 'marketing');
const workspace = path.join(root, 'site/fact-check');
const output = path.join(root, 'vercel-public');
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', GATEWAY_MARKETING_BASE_PATH: '', GATEWAY_COMBINED_MARKETING: '1' };

if (process.env.GATEWAY_SKIP_INSTALL !== '1') {
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: marketing, env, stdio: 'inherit' });
}
execFileSync('npm', ['run', 'build'], { cwd: marketing, env, stdio: 'inherit' });
const exported = path.join(marketing, 'out');
assert(existsSync(path.join(exported, 'index.html')), 'Marketing export missing');
const html = readFileSync(path.join(exported, 'index.html'), 'utf8');
assert(html.includes('/_next/') && !html.includes('/marketing/_next/'), 'Marketing assets must use root paths');
assert(html.includes('href="/workspace"'), 'Combined marketing CTA must stay on this origin');
assert(html.includes('whole picture.'), 'Marketing homepage missing');
assert(!existsSync(path.join(workspace, 'workspace.html')), 'Workspace entry collision');

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(workspace, output, { recursive: true });
renameSync(path.join(output, 'index.html'), path.join(output, 'workspace.html'));
// Root is the actual marketing document; never depend on rewrite precedence or a redirect.
for (const entry of readdirSync(exported)) {
  const target = path.join(output, entry);
  assert(!existsSync(target), 'Marketing/workspace asset collision: '+entry);
  cpSync(path.join(exported, entry), target, {recursive:true, force:false, errorOnExist:true});
}
function compare(source, target) {
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const a = path.join(source, entry.name), b = path.join(target, source===workspace&&entry.name==='index.html'?'workspace.html':entry.name);
    if (entry.isDirectory()) compare(a, b);
    else if (entry.isFile()) assert(readFileSync(a).equals(readFileSync(b)), 'Workspace asset modified: '+entry.name);
    else throw new Error('Unexpected workspace entry: '+entry.name);
  }
}
compare(workspace, output);
console.log('Marketing export staged at /; workspace at /workspace, original workspace assets byte-identical.');

// Explicit opt-in for isolated integration previews only; production remains unchanged.
if (process.env.GATEWAY_LOCAL_LAB_PREVIEW === '1') {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-local-lab.mjs')], {cwd:root, env, stdio:'inherit'});
  const target=path.join(output,'local-lab');
  assert(!existsSync(target),'Local lab asset collision');
  cpSync(path.join(root,'.local-lab-build'),target,{recursive:true,force:false,errorOnExist:true});
  assert(existsSync(path.join(target,'manifest.json')),'Local runtime manifest missing');
  const entry=path.join(output,'workspace.html');
  const workspaceHtml=readFileSync(entry,'utf8');
  const anchor='<p id="workspace-subtitle"';
  assert(workspaceHtml.includes(anchor),'Workspace integration anchor missing');
  writeFileSync(entry,workspaceHtml.replace(anchor,'<p class="note"><a href="/local-lab/">Install or manage private on-device AI</a></p>'+anchor));
  console.log('Isolated local model lab staged at /local-lab/; no hosted inference activation.');
}
