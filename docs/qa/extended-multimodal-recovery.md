# Issue #80: controlled accuracy recovery, 2026-12-08
Read exact-head native logs from initial run 48025797429 (d5541c3) and Moonshine run 48079966535 (7f057f389e8f50a772c0a6f332d773a38ec46a10); original evidence remains unchanged. Six initial artifacts and three Moonshine artifacts listed and unexpired; archive contents not independently extracted.
 
| Model | Chromium | WebKit | Firefox | Status |
|---|---:|---:|---:|---|
| SmolVLM | 9/15 | 9/15 | 10/15 | failed |
| Whisper Tiny English | 1/3 | 1/3 | 1/3 | failed |
| Moonshine Base | 3/3 | 3/3 | 3/3 | controlled gate passed |
 
SmolVLM: spatial reasoning failures and output-contract failures; absent object and absent text each fail on all three engines. Whisper: silence raw " you", pure tone raw " (phone ringing)" on all three; actual inference, not infrastructure failure. Moonshine Base: WER/CER 0% on the one JFK recording across all three browsers; silence and tone output exactly empty; native latencies 3470/4615/3069 ms for speech on Chromium/WebKit/Firefox respectively; zero observed outbound requests. This clears the controlled replacement ASR gate, not representative human speech, resource, licensing or production acceptance. Retain failed candidates' raw logs/artifacts.
 
## Corrective implementation
New standalone Gemma 4 E2B adapter uses exactly the existing 15 fixtures and scoring; no threshold changes. It preserves the pinned native LiteRT builder, GPU backend checks, offline integrity, malformed PNG rejection and actual fresh-chat inference. Same image may intentionally appear with multiple questions; input SHA256 recorded per case. Evidence preserves manifest chunk hashes, raw outputs and timing. Chromium software WebGPU only for this first test; WebKit/Firefox explicitly not tested, not passed. No broad vision qualification or physical mobile claim. No changes to shared runtime, PR #69, prior tests or production.
 
## Remaining closure gates
Real licensed holdouts, Florence OCR, broader human speech including multiple accents and speakers, general environmental audio, Kokoro quality/reliability, explicit browser compatibility gaps, memory/resource/physical device and redistribution review. Request independent QA of hallucination resistance and exact native evidence; no further unchanged SmolVLM or Whisper retries.
