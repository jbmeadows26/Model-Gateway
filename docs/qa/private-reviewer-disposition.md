# Private reviewer qualification disposition

Decision: Neither SmolLM2 revision is qualified for independent code review. Keep the existing dual-model path experimental; do not present a response as verification or enable production reviewer promotion.

| Candidate | Exact model revision | General strict conformance | Review strict conformance | Disposition |
| --- | --- | --- | --- | --- |
| SmolLM2-135M-Instruct | 12fd25f77366fa6b3b4b768ec3050bf629380bac | 0/3 | 0/2 | Failed |
| SmolLM2-360M-Instruct | c38281e01d0c0b0c36eac2f5bcb5b51fa2e803fc | 0/3 | 0/6 | Rejected for replacement |

Evidence:
- Integrated baseline: commit 58d61cc85cac26dd98a8a927fe0dd830fcfc0fec, [run 47578362187](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47578362187), Chromium job 145856862461 and WebKit job 145856862207.
- Isolated candidate: commit 9c28bc699a34f5c1837852b8504262a218a25545, [run 47579077368](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47579077368), Chromium job 145859133883 and WebKit job 145859134051.

Both engines reproduced the same responses. The 360M candidate produced incorrect yes/no decisions on five of six review cases, and a correct lowercase/mixed-case response on the sixth that failed the exact requested format. These are engineering-authored strict conformance cases, not a comprehensive semantic benchmark. No native natural-completion or physical-device certification is established. Passing the capture job only means the evidence was collected, not that the reviewer passed. Qwen Coder's three coding cases do not establish independent review capability.

Promotion requires a different qualified model with exact pinned artifacts, documented license and independent model lineage from the developer model; frozen evaluation cases including false approvals and false rejections; separately assessed semantic correctness and instruction conformance; native completion evidence; physical-device resource testing; human approval. Do not relax existing failed fixtures, retry for correctness or promote the 360M candidate based on successful inference. No hosted fallback or additional spend.
