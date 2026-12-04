# Browser-local licensing release gate

Scope: isolated SmolLM2 lab, not approval for the model catalog or integrated workspace.

- Exact model: HuggingFaceTB/SmolLM2-135M-Instruct at 12fd25f77366fa6b3b4b768ec3050bf629380bac. Publisher card declares Apache-2.0; card metadata alone is not redistribution approval.
- Runtime: @huggingface/transformers 3.8.1. Resolve the exact ONNX Runtime Web version from the verified package, never a floating latest version.
- Collect original publisher license/notice texts and record their digests in the CI artifact. Do not mistake evidence collection for clearance.
- Model bytes are downloaded from the pinned publisher URL by the browser in the isolated lab; review the integrated release separately for hosting, mirroring, modifications and notices.
- Before production, review the full bundled dependency inventory and retain applicable copyright, license and notice text alongside the distributed application. Include a user-accessible notices location.
- Missing or disputed license evidence, unknown bundled dependency licenses, or changed artifact versions remain release blockers. No model activation based solely on a green evidence-collection check.

Next acceptance: inspect generated inventory, reconcile bundled components and exact bytes, package notices, then test delivery from the consolidated release. Independent review remains outstanding.
