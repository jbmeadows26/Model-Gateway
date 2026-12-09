# Elephant Engineering Control Plane (EG94)

Isolated qualification only. No production code, deployment, existing schedules, or backlog #77 changes.

## Current components
- Pure task policy: select eligible work, serialize selection, reject stale claims, route two failed attempts to audit, require CI and independent reviewer at identical SHA. This is not a distributed lock; caller must persist state with compare-and-swap and verify evidence against GitHub before using it.
- OpenRouter transport qualification: exact free model (Flint 1.1), live catalog must list all pricing as zero, explicit zero price ceilings, no model/provider fallback, one bounded POST, no code or secret in the prompt, random nonce, require provider usage cost zero and actual response.
- Unit test fixtures are synthetic protocol tests only, never inference evidence.

Run locally from repo root:
    python3 -m unittest discover -s .engineering/control-plane -p 'test_*.py' -v

The isolated push workflow runs unit tests on this branch. Live probe is opted in only by a trusted branch push with [eg94-probe] in its head commit message, and manual dispatch if the workflow becomes available on default branch. This is a bootstrap alternative to dispatch (GitHub requires a workflow on the default branch). Do not use pull_request_target or untrusted forks. The job references engineering-automation and the existing OpenRouter repository secret; migration to an environment-only secret and verification of branch rules and account cutoff remain prerequisites for routine autonomous execution. No third-party agent receives the key.

## Further gates
1. Verify the actual CI run and provider-reported zero cost; HTTP error or missing cost is a blocker, not a pass.
2. Independently review evidence and check OpenRouter activity.
3. Pin a vetted OpenCode release and dependencies. Run in a disposable sandbox with no GitHub write credentials, no production credentials, no external tools, and a separate free-only inference proxy that strips overrides and enforces request limits. Do not expose the raw API key to the agent. Qualify a real bounded bug fix with unchanged tests and separately verified patch.
4. Build persisted leases and GitHub-backed evidence validation. Only then consider narrowly scoped write automation; owner approval required before modifying existing schedules or deployment.

No automatic merges or production deployment. No Codex. No paid fallback. Owner retains final release approval.

## Agent qualification and persistent orchestration

- Run 48222575011 at f88294433cf8d6d30a2c2967bd4c2c33aaebb61d reproduced the defect, made four real free-model requests, and passed eight unchanged verifier tests. Candidate SHA256: 6700c8f35c044a14ae61c7ee71cf3c37205858486a958cb88075a2987d655abf. The reviewed two-line identity normalization patch was integrated without modifying acceptance criteria. The pre-fix source is kept as pilot_baseline.py only for reproducible qualification.
- Confirmed budget exhaustion is separately classified from upstream or policy errors. Only trusted proxy events and six distinct zero-cost generation records allow candidate testing after budget exhaustion. All other agent/proxy failures remain blocked. Candidate hash/diff is recorded before verification; passing tests never replace code review.
- The separate engineering/control-plane-state branch stores the real assignment ledger. ledger.py provides versioned claims, unique lease nonces, stale-owner rejection, bounded retry and expired-lease audit. Its GitHub Contents API adapter uses the current blob SHA as the compare-and-swap precondition. The qualification workflow reads the actual ledger on branch pushes and computes a decision; it cannot write to it. CAS conflict tests use fixtures, not a live GitHub write test.
- The ledger deliberately has no mark-verified CLI or automatic assignment writes until live GitHub CI/review evidence verification and credential/security gates are complete. The initial ledger contains actual remaining EG94 work only. No issue-comment text is sent to an agent, no event from an untrusted fork can invoke the pilot, and no existing task has been changed.
