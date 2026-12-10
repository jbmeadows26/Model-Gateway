# Shared qualification framework — #88 / #77

Independent read-only implementation; base 99896b6e807f4cb3ce6c2dc1d6af90510e5807e0. Existing planner and aggregation branch remain untouched. This is an initial adapter, not backlog closure. Source run 48020494549 attempt 1, BGE candidate, three desktop browsers. Existing evidence only: no new inference or approvals.

## Acceptance obligations
- [ ] Exact-commit artifact download and archive digest validation, plus independent reconstruction of BGE fixture ranking on all three engines.
- [ ] Extend strict adapters to each candidate and required capability, including failure records, artifact expiry and upload failure recovery.
- [ ] Canonical model-family and variant identities with explicit license, runtime, weight and fixture provenance; no duplicate counting across modalities.
- [ ] Common evidence schema and integration with existing planner/aggregation.
- [ ] Verify dependency mapping and measured savings; full release regression remains mandatory.
- [ ] Standardize measured latency, throughput, memory/storage, cold/offline coverage, integrity-verified cache and eligibility screening.
- [ ] Independent QA review and integration by primary owner.

The BGE legacy evidence records scores, not raw embeddings or complete pinned runtime/weight hashes; upstream MIT is checked in the candidate build but conversion/runtime distribution review remains pending. No certification or count change. Contract fixtures are synthetic tests of evidence validation, not inference.

Pilot workflow is push-only on the isolated track. No edits to integrated functional acceptance, existing specialist workflows, deployment or billing. A draft PR against qa/functional-acceptance will allow integration review; do not merge or promote without authorization.

## Expansion
Initial run 48130335058 verified 6/6 contract tests and 9/9 historical BGE fixtures across three browsers. The next implementation generalizes the adapter to E5, MiniLM, Nomic and MS MARCO reranking, retaining exact frozen fixture IDs and thresholds. Registry coverage explicitly marks all unsupported candidates. Only Nomic records fixture elapsed time. No new model count or release claim.

## Corrective handoff
Preserved passing run 48138418848 (8/8 contract tests, 51/51 historical ranking records across 15 artifacts). Added ten adapters for NER, NLI, multilingual detection, injection classification, document classification, vision, OCR and speech. Recompute gates rather than trust pass flags; validate negative controls, document arithmetic, and WER. Remaining unsupported adapters and non-recorded measurements remain explicit. No fresh inference or qualification promotion.

## Canonical accounting and rejection evidence
Canonical inventory covers all 25 registered capability contracts; shared Gemma text/vision/audio and Kokoro acoustic/TTS checkpoints are deduplicated, and the independent review workflow is not a distinct model. Four rejected configurations are checked against exact isolation-only runs and retain failure-run pointers; an isolation success is not native inference. Historical artifact coverage never increases the qualified-model count. The inventory deliberately leaves runtime, weight and license provenance incomplete when not established, and distinguishes physical-device and release acceptance. Integrate this read-only JSON with the primary aggregation branch and the truthful capability registry (#85); resource metrics use separately identified observed elapsed time, not physical-device estimates (#83).

Round 2 correction: 15/15 contract tests passed at 37abd63; 14/15 adapters verified; BERT was blocked because run 48020494354 was retried after attempt 1 Chromium artifact upload failed. Exact attempt 2 job records and all three archive creation timestamps match their successful upload windows. Pin attempt 2 and require matching upload timestamps for each archive; no rerun or relaxed native gate. Historical attempt 1 remains a failed infrastructure record.

Round 2 extension: implement remaining six native candidate adapters, including frozen static coding scorer, exact waveform PCM/hash/independent WER, and three desktop-only Gemma gates with weight digest/runtime/OPFS checks. No new model inference; unsupported or malformed archive layouts fail closed. Gemma speech validates source WAV digest linkage, not independent resampling replay; license and release approval remain separate.

## Canonical consumer handoff integrity

Canonical coverage is not self-authenticating: a claimed verified capability must have exactly one matching adapter report, pinned run/attempt/model/revision, complete expected engine receipts, unique positive artifact IDs, archive SHA-256 digests and positive fixture counts. Conflicting or partial runtime/weight provenance blocks that row; missing optional provenance remains unknown, not approved. Missing or inconsistent receipts cannot contribute to the distinct-checkpoint artifact coverage count. This is a historical evidence-consumer subgate, not native qualification, new inference, integration completion, redistribution or physical-device approval.

## Primary planner consumer, isolated integration
The artifact pilot now invokes the existing planner's exported `changedInputs` function on the actual checked-out ancestry and real source diff, after the exact historical artifact replay. `planner-handoff.json` carries per-candidate historical receipts, canonical identities, rejection evidence and dependency invalidations for the primary aggregation and workspace owners. All execution, reuse, qualification, licensing and release authority is explicitly false; the real primary planner's decision logic is unchanged. Controlled negative tests reject incomplete/duplicate/contradictory receipts and authority inflation. This is an actual CI consumer integration on the isolated track, not a change to the primary branch or production registry; primary adoption, performance and independent acceptance remain outstanding.
