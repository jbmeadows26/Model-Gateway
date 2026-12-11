# Browser-local licensing release gate

Scope: isolated SmolLM2 lab, not approval for the model catalog or integrated workspace.

- Exact model: HuggingFaceTB/SmolLM2-135M-Instruct at 12fd25f77366fa6b3b4b768ec3050bf629380bac. Publisher card declares Apache-2.0; card metadata alone is not redistribution approval.
- Runtime: @huggingface/transformers 3.8.1. Resolve the exact ONNX Runtime Web version from the verified package, never a floating latest version.
- Collect original publisher license/notice texts and record their digests in the CI artifact. Do not mistake evidence collection for clearance.
- Model bytes are downloaded from the pinned publisher URL by the browser in the isolated lab; review the integrated release separately for hosting, mirroring, modifications and notices.
- Before production, review the full bundled dependency inventory and retain applicable copyright, license and notice text alongside the distributed application. Include a user-accessible notices location.
- Missing or disputed license evidence, unknown bundled dependency licenses, or changed artifact versions remain release blockers. No model activation based solely on a green evidence-collection check.

Next acceptance: inspect generated inventory, reconcile bundled components and exact bytes, package notices, then test delivery from the consolidated release. Independent review remains outstanding.

## ONNX upstream availability incident
The exact prerelease package is `1.22.0-dev.20250409-89f8206ba4`. Microsoft's commit endpoint returned HTTP 404 in CI run 47289176928. The full historical commit was resolved in Intel's fork: `89f8206ba4f1c22c39e0297fb55272e8ce8cd7d0`. Its LICENSE and ThirdPartyNotices.txt Git blob IDs were inspected at that commit and pinned in scripts/onnx-license-pin.mjs. Only missing publisher responses (404/410) permit the exact historical fork fallback; all bytes must match the pinned Git object IDs. This is archived source evidence, not a fresh publisher signature or a complete redistribution approval. Do not use an unreviewed replacement version or an arbitrary branch. Independent audit of bundled-component coverage and notice delivery remains mandatory.

## Notice delivery candidate
The isolated licensing CI builds the lab, packages exact notice bytes under `notices/`, links the index from the generated lab page and tests HTTP delivery against recorded digests. This deliberately leaves shared build and worker source untouched while parallel model work is active. The release integration owner must invoke the packaging step in the actual release pipeline and verify production notice delivery; additional bundled dependencies and independent review remain open.

## Consolidated isolated candidate adoption
The combined preview build now collects and packages the existing pinned publisher notice inventory before copying the lab into `vercel-public/local-lab`. The dedicated CI checks publisher runtime bytes and served notice bytes from that actual output. Production local execution remains disabled; bundled/transitive coverage and independent commercial redistribution approval remain outstanding. No new model or dependency version is introduced.
