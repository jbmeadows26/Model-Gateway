# Elephant Engineering Control Plane (EG94)

Isolated qualification only. No production code, deployment, existing schedules, or backlog #77 changes.

## Standing engineering instruction — parallel by default

Owner direction, 2026-12-09: maximize safe concurrent execution to clear the backlog. This is an operating requirement, not an optional recommendation.

- At the start of every engineering cycle, identify all actionable tasks, dependencies, shared files, resource limits and acceptance gates. Launch independent tasks concurrently whenever safe.
- While CI, model qualification, or an external approval is pending, advance every practical unblocked workstream. A blocker on one track must not stall unrelated tracks.
- Use separate read-only CI jobs or isolated branches/worktrees when necessary. Do not create redundant PRs or duplicate assignments. Keep shared-state writes, overlapping file changes, budget reservations and dependent acceptance gates serialized with ownership and CAS protections.
- Preserve zero additional spending, no Codex, pinned dependencies, strict native evidence, independent review, bounded retries and no paid fallback. Never weaken tests or bypass security for speed. Do not change the five existing scheduled tasks or production without authorization.
- Resolve actionable audit findings in the same engineering cycle where possible. If a blocker needs external authorization, document the exact missing prerequisite and continue other work; do not repeatedly retry rejected configurations.
- Before ending a cycle, reconcile actual GitHub outcomes, persist evidence, and advance the next available independent assignment where the current execution permits. Report only verified completion and genuine remaining blockers. No status-only stopping point while actionable authorized work remains.

## Standing engineering instruction — notification-to-action

Owner direction, 2026-12-09: review every engineering notification received, regardless of whether it indicates success, failure, cancellation, a review, a security finding, or another status change. Verify the actual source, determine whether it is actionable, and execute the appropriate authorized action immediately in the same engineering cycle where possible. A notification is not a completed assignment.

- Reconcile the notification against current GitHub run, attempt, head, job and acceptance evidence; deduplicate without discarding genuine new events.
- On success, validate the required evidence and advance the next eligible task or gate. On failure or cancellation, inspect the cause, audit, correct and retest within existing authorization and retry limits. Do not retry failed model quality to obtain a pass.
- Review approval, changes requested, dependency and security notifications against current state; resolve actionable work in parallel without relaxing security, spend or release gates.
- If no action is needed, record the reason. If blocked by an external prerequisite, record the specific blocker, continue other eligible work, and request owner action only when actually necessary.
- Persist the action, evidence and unresolved disposition; do not merely report a status or wait for the owner to relay CI results. End owner-facing summaries with **Action Required From You**, including direct mobile-friendly steps when needed, or **None**.

## Standing engineering instruction — live owner status window

Owner direction, 2026-12-09: provide a compact, mobile-friendly live engineering status window for every substantive engineering execution, so the owner can follow actual progress and the current stage without requesting updates or monitoring CI manually.

- Open with the objective and a compact task/status view. During active execution, update the owner-visible view at material transitions (assignment, implementation, CI start, failure, audit, correction, retest, acceptance or blocker), and provide concise progress updates during longer work. Do not let status reporting interrupt or replace actionable engineering.
- Show concurrent workstreams separately, with current task, stage, state (queued, running, verifying, passed, failed, blocked or completed), last verified update, and next action. Show actual test counts or backlog completion counts where available; never invent percentages, elapsed-time estimates, live activity or completion.
- Link each active GitHub run/PR/issue to its authoritative live status; distinguish a chat snapshot from a genuinely live source. When continuous refresh in chat is unavailable, provide the latest verified snapshot, live GitHub links and a refresh path. Do not claim a static message updates itself or that the chat is working in the background.
- Reconcile status with exact run/job/head and persisted ledger evidence. Display failures and subsequent corrective actions rather than hiding them; passing CI is not equivalent to independent acceptance.
- Keep the view concise and update only changed state. Include blockers, pending gates, and a final **Action Required From You** section (None when no owner intervention is necessary).
- Preserve existing hourly reporting, zero additional spending, no Codex, no new scheduled tasks, no unauthorized production changes, strict acceptance, and safe parallel execution. A future persistent dashboard must use verified status data and existing infrastructure, and must not require paid services or weaken permissions.

## Standing engineering instruction — review boundaries and centralized exceptions

Owner direction: customer-facing independent model review is a bring-your-own-API-key (BYOK) capability, with user-selected supported providers and no OAuth integration in scope. Provider credentials must be isolated, redacted, never used for internal engineering, and never silently invoked or charged. No configured reviewer means review is unavailable, not implicitly passed. Preserve actual independent-review acceptance requirements and privacy/security gates; any product scope change to #82 or #77 requires explicit reconciliation by their owners. Internal engineering code review is separate: failed local reviewer qualifications remain rejected, and customer BYOK does not satisfy internal security or code-review approval.

Send every unfamiliar engineering failure and unresolved audit to the single [Engineering Exception Inbox #96](https://github.com/jbmeadows26/Model-Gateway/issues/96). The owning track must review, deduplicate, document sanitized evidence, severity/impact, action taken, next action and actual owner intervention needs; keep the original issue authoritative for acceptance. Continue actionable independent work and update the exception when verified resolved. Never expose secrets, private customer content or sensitive raw logs in the public repository. Include the exception inbox link in the live status window. Repository-wide automatic intake is a separate unqualified implementation requirement; use the inbox directly until automated coverage is verified.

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

## Operational qualification gate (EG94)
All inference modes now require the dedicated **EG94_OPENROUTER_API_KEY** environment secret (not the old repository-scoped key). A negative control runs without an environment; a positive control authenticates the dedicated key and verifies zero-dollar key limit metadata. No raw key values or provider billing details are printed. The repository-level key is no longer used by this workflow. Its other consumers and removal/rotation require owner verification. GitHub account-level hard spending limits still need owner confirmation.
 
Daily limit: 12 reserved requests per UTC day for this control plane, including failed attempts; one for a probe, six for a coding pilot. GitHub blob-SHA CAS persists the full reservation before inference, exact run/attempt/head/day is rechecked in the inference job, and rollover blocks further requests. No refund, no paid fallback. This intentionally does not cover other OpenRouter consumers or infer provider account-level quota. No automatic recurrent inference.

Supply chain: pinned base digest from the prior qualified run; all 41 previously downloaded Debian package versions locked and checked after installation; npm lock retrieved from credential-free CI, all tarball entries restricted to HTTPS npm registry and SHA512 integrity; npm ci ignores package install scripts; use locked native Linux executable. Apt packages are authenticated by signed Debian repository metadata, but an immutable package archive and full vulnerability review remain separate security gates.

New defect: missing lease field passes validate() and crashes plan(). A separate CI job reproduces the real regression, then a gated coding pilot may create a single authorized candidate. The AST guard allows only an early missing-lease ValueError check, and the separate verifier runs the original five ledger tests plus the new regression. No code is automatically applied or accepted.

Activation order:
1. Owner creates dedicated zero-dollar key, adds it only to engineering-automation environment under EG94_OPENROUTER_API_KEY, verifies allowed branch and billing hard stops. Do not disclose key in chat. Retain legacy key until other usages checked.
2. Author submits trusted branch push containing [eg94-new-defect]; supply-chain, credential and reservation gates precede inference. Failed gate remains blocked.
3. Independent authorized reviewer reviews exact head and audit. Owner approves operational rollout only after real new-defect qualification, live budget and security controls.
4. Existing issue #77 subtracks and five scheduled tasks remain unchanged. Initial integration should import only explicit, owner-approved assignments into the ledger; no blanket transfer, release or production scope. Start one bounded task at a time; evidence must match commit and independent acceptance. Enable cross-workflow remediation and update existing tasks only after qualification.
