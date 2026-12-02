# Independent provider activation — ongoing engineering track

Issue #54 governs provider eligibility; this work is separate from draft design PR #57. Keep one active implementation PR for this development chat, reusing it for compatible fixes/tests until merge. No provider approvals, secret handling, spending, public inference or user-device downloads are implied by this PR.

## Local model candidates

Qwen3 0.6B and 1.7B ONNX conversions are initial small-model candidates (not the complete eventual catalog). Official public sources:
- https://huggingface.co/Qwen/Qwen3-0.6B
- https://huggingface.co/Qwen/Qwen3-1.7B
- https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX
- https://huggingface.co/onnx-community/Qwen3-1.7B-ONNX

The metadata audit checks public/non-gated status, exact revision hashes, declared Apache 2.0 metadata, conversion base provenance, upstream license-file presence, relevant model files, reported sizes and available LFS SHA-256 values. Missing/conflicting information remains unverified. The audit does not fetch a license text, model weights, tokenizer, or runtime; its reported candidate file sizes are not a complete download estimate. A license declaration is not legal approval. No device or model performance has been tested. Only a separately reviewed exact artifact manifest and explicit device download consent may enable execution, with no hosted fallback. Daily public catalog workflow retains the bounded JSON report; PR CI exercises synthetic contracts only. No inference or credentials are used.

## Next engineering gates

- Review exact candidate license/NOTICE and conversion artifact provenance.
- Establish complete versioned artifact manifest and measured local runtime compatibility on actual devices.
- Independently verify official Copilot SDK read-only preflight against pinned release, delegated authorization and hard spend control; do not expose personal tokens.
- Verify Gemini fixed test result only with owner consent; maintain other providers and official ChatGPT/Codex tracks independently.
- Review scheduled half-hour handoff evidence; repair actual failures on the active PR.
