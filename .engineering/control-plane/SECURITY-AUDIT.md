# EG94 security audit — engineering review, not independent approval

Scope: isolated control plane and single-defect OpenCode pilot. No approval to merge, schedule continuously, or grant agents write tokens.

| Finding | Severity | Disposition |
|---|---|---|
| Repository-scoped OpenRouter secret remains present; environment-only isolation not independently established | High | Owner must migrate and verify secret scope before enabling unattended inference |
| Agent-generated Python could forge test outcomes if arbitrary changes ran in the verifier | High | Pilot-specific AST guard now rejects every unrelated semantic change before running unchanged tests. General coding tasks still need a distinct trust boundary and reviewer |
| Docker base image and transitive npm dependencies not digest/lock pinned | High | OpenCode exact version alone is insufficient. Block routine use until verified immutable supply chain |
| Per-process request limit does not cap total daily or concurrent provider calls | High | Six requests per pilot retained, no recurring or automatic inference triggers; account-level limits/cutoff still unverified |
| GitHub token with contents:write can technically write beyond a single ledger file | High | Only a separately opted-in trusted job receives it; agent never receives token; production ledger remains read-only. Scope to separate repository or least-privilege app before routine writes |
| Independent reviewer identity cannot be inferred from the connected account | High | Existing machine-verifiable review gate remains fail-closed. Owner authorization #002 allows separate QA agent technical disposition followed by explicit exact-head owner authorization; no author self-review, fabricated GitHub approval or automatic ledger promotion |
| Existing branch-scoped workflow does not automatically receive repository-wide workflow_run events | Medium | Same-run event routing only; cross-workflow automatic remediation remains gated |
| Model responses and tool inputs are untrusted | Medium | No external network, no credential or repo mount, no shell tool, read-only root, scoped writable directory; only bounded patch evidence passes to host |
| Public branch ledger has no confidential content | Low | Assignment IDs and non-secret lease IDs only; no secrets or private code |

Live lock test uses a dedicated disposable file on the state branch, not the actual queue. The event router emits decisions rather than executing unreviewed remediation or paid requests. Historical CI is rechecked against GitHub, not treated as approval for current head. Security review in this file is author-side; separate independent review is outstanding.

## Owner authorization #002 — December 9, 2026

[Approved governance record](https://github.com/jbmeadows26/Model-Gateway/issues/94#issuecomment-7564692884). A separate QA agent must examine the exact candidate, raw CI evidence, security findings and residual risks and publish a PASS or BLOCKED disposition. Owner authorization for the exact merge or activation remains separate. This does not constitute a GitHub review approval, alter branch protection, or authorize unattended writes. Until a separately qualified mechanism validates both records, the existing automated security ledger remains blocked. No comment text is accepted as an executable command or automatic authorization. A changed head invalidates the prior technical disposition. Distinguish limited monitoring activation from full engineering automation parity.
