# Physical-device cross-device acceptance (P0)

Status: **NOT RUN**. CI browser engines and viewport emulation never certify physical hardware. Use only an isolated preview of the exact reviewed commit, with no provider credentials or paid routes. Do not run these checks against production unless separately approved.

## Evidence matrix

| Physical environment | Browser | Status |
|---|---|---|
| iPhone | Safari | NOT RUN |
| iPad | Safari | NOT RUN |
| Android phone | Chrome | NOT RUN |
| Android tablet | Chrome | NOT RUN |

For each row, record device make/model, OS version, browser version, preview URL and commit SHA, available storage (if exposed), portrait/landscape dimensions, test time, steps and observed output. Use only public fixed test prompts and redact identifiers or credentials. Record screenshots of results and failures where feasible. Do not submit private prompts.

## Repeat on each device

1. Open the isolated workspace in a normal browser profile. Before model installation, enter "Reply with hello." and confirm private execution refuses to run.
2. Follow the workspace's install/manage link. Verify no model download before explicit consent. Install and wait for verified status.
3. Return through the lab's workspace link. Run "Name one color." Record the actual visible response. Repeat in landscape and portrait; controls must remain reachable without horizontal clipping.
4. Switch to airplane mode (ensure Wi-Fi is off). In the already-open workspace, run "Name one animal." Record response or exact error. Open a fresh browser tab and navigate to the same workspace URL while offline. Run "Name one fruit." Record response or exact error.
5. Reconnect. Verify cancellation, recovery and model removal. Return to workspace and verify the removed model cannot execute without reinstalling.
6. Record whether browser storage estimates and failure messages are available. Do not fill a personal device's disk or induce real OOM by force. Actual resource exhaustion requires a controlled disposable hardware or device-lab environment.
7. If available, repeat the installation handoff in private browsing and a second tab. Report these separately; do not substitute them for normal-profile results.

## Acceptance

A row passes only after all required steps have observed results and the exact preview revision is identified. Unsupported capabilities, unavailable devices and missing evidence remain open. A green CI run does not change any physical-device row. No physical device tests have been performed by this commit.

## P0 model-by-device qualification (December 6, 2026)

Separate three levels: preliminary model capability (isolated native inference), browser-engine/viewport compatibility, and physical mobile acceptance. Only the last can certify a mobile device/model/capability combination. The release gate remains blocked on all four physical-device classes. No physical mobile certification has been observed for any of the 11 preliminarily qualified models.

| Model | Preliminary capability | Mobile suitability estimate | Physical mobile status |
|---|---|---|---|
| SmolLM2 135M | General | High | NOT RUN |
| Qwen2.5 Coder 0.5B | Coding | High | NOT RUN |
| BGE Small EN v1.5 | Embeddings | High | NOT RUN |
| Whisper Tiny English | Transcription | High | NOT RUN |
| SmolVLM 256M | Vision | High | NOT RUN |
| Florence-2 Base | OCR | High | NOT RUN |
| E5 Small v2 | Retrieval | High | NOT RUN |
| Moonshine Tiny | Transcription | High | NOT RUN |
| Kokoro 82M | Speech synthesis | High | NOT RUN |
| Qwen3 0.6B | Coding only | Device dependent | NOT RUN |
| Gemma 4 E2B | General/review desktop | Desktop qualification only | NOT RUN |

Suitability is a planning estimate, not a runtime guarantee. Gemma's 2,340,870,772-byte model plus runtime and activation memory remains optional for compatible devices. Do not force its download or claim browser performance from native Android/iOS SDK claims.

For each required physical class and each offered model/capability, perform the existing device steps using the exact reviewed isolated preview. Record immutable model revision and SHA-256 of its artifact manifest, lineage source, raw outputs and test evidence link. Explicitly test consent, verified installation, real inference, fresh-tab offline execution, both orientations, cancellation/recovery/removal, resource admission and safe sequential execution under realistic device limits. No manual software installation or paid cloud fallback. Test resource admission without forcing real device exhaustion; browser storage estimates are not reliable available-RAM measurements. Where resource compatibility cannot be established, do not advertise support. Route to an independently qualified lightweight model, or report unavailable. Keep larger models optional and avoid treating same-lineage variants as independent reviewers.

Release critical mobile capability minimum: at least two independently sourced model families per physical class for advanced reasoning, code generation, independent code review and fact-checking/synthesis. Model family and capability claims require independent human review of actual evidence, not just self-reported labels. For review of a draft, reviewer lineage must differ from the drafting model; end-to-end verification remains required. Do not count the same model twice across modalities. Document unsupported capabilities and keep the release gate open; no waiver implied.

The launch registry's device-compatibility gate now requires individual evidence types for iPhone Safari, iPad Safari, Android phone Chrome and Android tablet Chrome, alongside existing independent verification and production release evidence. The validator rejects absent, emulated, incomplete, mismatched-commit and same-family-only evidence. Validation of the record's structure is not authentication of the underlying physical test; independent review remains mandatory. No physical results or certification are supplied by this change.
