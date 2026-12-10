// Read-only release preflight; never deploys or mutates GitHub/Vercel.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const REQUIRED = Object.freeze([
  'Marketing preview build',
  'Marketing browser QA',
  'Independent multimodal model coverage audit',
  'Native direct provider contract QA',
  'Publish independent Free Model Gateway',
  'Extended cross-device platform QA',
  'Exact browser-local model inference QA',
  'Browser local model candidate qualification',
  'Workspace functional acceptance',
  'Cross-device inference QA',
  'Local security provenance gate',
  'Production release preflight regression',
]);
export const MANUAL = Object.freeze([
  'ownerVisualAcceptance', 'providerEntitlementAndZeroCharge',
  'licenseAndRuntimeSecurity', 'independentSecurityAudit',
  'physicalDeviceAcceptance', 'independentModelExecution',
  'draftReviewCorrection', 'offlineRecoveryAndExport',
  'isolatedCandidateDeployment', 'rollbackReadiness',
]);
const validSha = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
export function evaluate(sha, runs, evidence) {
  if (!validSha(sha)) throw new Error('Exact 40-character candidate SHA required');
  const blockers = [];
  for (const name of REQUIRED) {
    const matching = runs.filter(r => r.name === name && r.head_sha === sha &&
      ['pull_request', 'push', 'workflow_dispatch'].includes(r.event));
    // Fail closed even for an unexpected additional failed/pending run.
    if (!matching.length || matching.some(r => r.status !== 'completed' ||
      r.conclusion !== 'success' || !Number.isSafeInteger(r.id))) {
      blockers.push('Missing or nonpassing exact-head workflow: ' + name);
    }
  }
  if (evidence?.candidateSha !== sha) blockers.push('Manual evidence is absent or for another SHA');
  for (const name of MANUAL) {
    const entry = evidence?.gates?.[name];
    if (entry?.status !== 'verified' || entry?.candidateSha !== sha ||
        typeof entry?.reviewer !== 'string' || !entry.reviewer.trim() ||
        typeof entry?.reference !== 'string' || !/^https:\/\/[^\s]+$/.test(entry.reference)) {
      blockers.push('Unverified manual evidence: ' + name);
    }
  }
  return { candidateSha: sha, eligibleForReleaseReview: blockers.length === 0, blockers };
}
async function readRuns(sha) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('Read-only GITHUB_TOKEN required');
  const runs = [];
  for (let page = 1; page <= 10; page++) {
    const url = new URL('https://api.github.com/repos/jbmeadows26/Model-Gateway/actions/runs');
    url.search = new URLSearchParams({head_sha: sha, per_page: '100', page: String(page)});
    const response = await fetch(url, {headers: {
      Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    }, signal: AbortSignal.timeout(20000), redirect: 'error'});
    if (!response.ok) throw new Error('GitHub workflow query failed: ' + response.status);
    const body = await response.json();
    if (!Array.isArray(body.workflow_runs)) throw new Error('Invalid GitHub response');
    runs.push(...body.workflow_runs);
    if (body.workflow_runs.length < 100) return runs;
  }
  throw new Error('Workflow pagination limit reached; refusing incomplete evidence');
}
async function main() {
  const [sha, file] = process.argv.slice(2);
  if (!validSha(sha) || !file) throw new Error('Usage: node scripts/production-release-preflight.mjs SHA EVIDENCE_JSON');
  const evidence = JSON.parse(await readFile(file, 'utf8'));
  const result = evaluate(sha, await readRuns(sha), evidence);
  console.log(JSON.stringify(result, null, 2));
  if (!result.eligibleForReleaseReview) process.exitCode = 1;
  // Evidence references are asserted, not authenticated. Human review remains mandatory.
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
