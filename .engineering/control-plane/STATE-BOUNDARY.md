# EG94 restricted state boundary — inactive candidate

The existing repository-scoped write token is too broad for unattended operation. The new SeparatedStateStore is an isolated transport candidate: the product repository uses a read-only credential for evidence; state reads and CAS writes use a distinct credential restricted by GitHub to a dedicated state-only repository (proposed jbmeadows26/Model-Gateway-State). The existing ledger schema, branch name and four exact state paths remain unchanged. The old workflows do not import this candidate; no state or credential migration has occurred.

## Provisioning gate
Owner authorization is required before creating the private state-only repository or configuring credentials. No paid service or additional scheduled task. No repository secrets or tokens in chat, code, logs, issue comments or artifacts. Do not create a credential until the separate security reviewer has assessed this design. Product read access and state contents write access must be separate; the latter must be restricted to the state repository at GitHub's authorization layer, not merely the Python allowlist. Disable Actions in the state-only repository; do not add application code, production credentials or confidential inputs. Preserve existing state history, attempt limits and leases by audited migration; do not reinitialize the live queue.

## Required live acceptance (not yet performed)
1. Independent QA checks exact candidate, permissions and synthetic transport tests.
2. Owner approves provisioning and restricted credential installation.
3. Verify credential scope from GitHub configuration, then demonstrate the state credential cannot write to the product repository and product credential cannot write to state. Use disposable nonproduction targets and approved negative-test protocol; do not attempt changes to main or production.
4. Verify exact four-file integrity, copy existing state and confirm CAS contention and recovery on a disposable state fixture before any live migration.
5. Independently approve exact migrated state and workflow changes. Only then activate a bounded state-only writer. Retain the existing five ChatGPT schedules until individual functional parity passes.

Neither the code nor the tests establish a live permission boundary. No automatic source edits, merges, deployment, inference or promotion are authorized.


## Launch migration candidate wiring (inactive until independent authorization)
All eight control-plane/parallel-qualification state writers use the dedicated state transport and product-repository contents:read. They require EG94_STATE_MIGRATION_READY=true and a separately provisioned protected engineering-state environment secret EG94_STATE_WRITE_TOKEN. State reads for the migrated planner, exception inbox, and inference reservation verification use a separate read-only state credential EG94_STATE_READ_TOKEN in protected engineering-state-read / engineering-automation environments. The read-only planner remains on the legacy ledger until migration is approved. No automatic fallback to old writable storage. Never provision these variables or secrets before independent review, verified server-side token scope, exact state copy and owner activation approval. The two hosted inference jobs and their reservation job additionally require EG94_HOSTED_INFERENCE_APPROVED=true; that flag is NOT billing evidence and must remain unset until a provider/account-wide hard zero-spend control is independently established. Existing tests exercise transport fixtures only, not actual credentials or live migrated state. This wiring does not qualify full corrective execution or replace any of the five tasks.


## Historical exception flood control
Repository-wide historical intake defaults to read-only evidence collection, even on scheduled/manual supervisor runs. Only a separately authorized EG94_HISTORICAL_PUBLICATION_APPROVED=true enables historical issue #96 publication, on scheduled/manual events. Each invocation can post at most five historical receipts in deterministic ascending run-ID order after exact verification and existing-marker deduplication. Remaining verified identities are explicitly listed as deferred in the run summary; unverified identities remain separately flagged. Current-head triage is unchanged. The 48-hour rolling created-time window and comment pagination ceiling mean deferred delivery is not guaranteed; expired records require explicit audit, not automatic claims of full coverage. No activation approval or expenditure is implied by this candidate.
