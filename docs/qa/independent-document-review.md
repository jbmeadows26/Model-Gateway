# Independent document review (#82)

Isolated candidate; no production or redistribution approval. No changes to other tracks or existing Gemma rejection.

## Frozen gates (before native execution)
- Deterministic tests must all pass; no floating-point currency, unsupported currency scales rejected. Source values remain untouched. Only integer quantities and invoice-level discount-before-tax, half-up rounding supported. These are explicit engineering choices, not universal tax rules.
- DeBERTa: 12/12 exact three-way decisions per engine, 36/36 overall; zero false acceptance and false rejection, all neutral cases correct; no ties, no outbound, invalid pair rejected. Internally authored controlled fixtures include contradictions, unsupported claims, adversarial instruction and predesignated holdouts; not legal or broad semantic review certification. NLI is a source-text claim classifier, not independent OCR or a factual truth oracle.
- Florence and SmolVLM: both receive identical original image pixels (SHA-256 equality), no primary output in secondary prompt. Both models must extract 6/6 fields per engine, 18/18 per model across engines; no external requests and invalid image rejection. Two simple original controlled document images only. A failure blocks promotion, even if inference succeeded. No retries for accuracy.
- Existing pinned builders and installer, model revisions, manifests and raw outputs retained. No new model, paid API, production entrypoint or deployment. Model-license notices/redistribution still pending.
- Deterministic tests use authored inputs, never count as native inference. No automatic correction from majority or NLI logits. Source-reference checks prove literal spans only, not semantic truth or model independence.

## Remaining gates
Broader corpus, actual independent held-out review, source-region attribution, omitted fields, multi-page/handwriting, resource safeguards, cancellation, offline reload, integration and physical devices. No global document verification claim. Preserve any failed outputs and coordinate with #84/#85/#88 rather than modifying their code.
