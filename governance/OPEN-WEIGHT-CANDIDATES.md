# Open-weight model procurement candidates — December 3, 2026

Owner supplied https://valuestreamai.com/free-models and https://www.ayautomate.com/blog/free-ai-models-commercial-use. Use as discovery leads, never as authorization. ValueStream reports 62 models as of its October 8 check, including 53 commercial-allowed, 8 conditional and 1 restricted. These are third-party counts, not Gateway inventory or independently confirmed current licenses.

## First investigation queue
| Exact upstream model | Upstream license evidence | Intended role | Access status |
|---|---|---|---|
| Qwen/Qwen3.5-4B | Apache-2.0 https://huggingface.co/Qwen/Qwen3.5-4B/blob/02e1cd006a40181ef9545b256b3642b8ee559e94/LICENSE | Local classification/routing/extraction | candidate only |
| Qwen/Qwen3.5-9B | Apache-2.0 https://huggingface.co/Qwen/Qwen3.5-9B/blob/bd2750eed1009cf6921b269adb0b27154ae5548f/LICENSE | Local coding and reasoning on stronger devices | candidate only |
| openai/gpt-oss-20b | Apache-2.0 https://huggingface.co/openai/gpt-oss-20b/blob/db6852caddef0cf0c1f729034ed700c84eab376e/README.md | Higher-memory local reasoning | candidate only |
| openai/whisper-large-v3-turbo | MIT metadata https://huggingface.co/openai/whisper-large-v3-turbo | Speech transcription on compatible devices | candidate only |
| black-forest-labs/FLUX.1-schnell | Apache-2.0 https://huggingface.co/black-forest-labs/FLUX.1-schnell/blob/adb67b7ac923e832bfb7284be9ae3d00bcdad000/README.md | Local image generation on stronger hardware | candidate only |
| onnx-community/Qwen2.5-0.5B-Instruct | https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct | Small browser runtime investigation | derivative license/provenance pending |
| onnx-community/whisper-tiny | https://huggingface.co/onnx-community/whisper-tiny | Small browser transcription investigation | derivative license/provenance pending |

Do not generalize family licenses: Whisper large-v3's Hub metadata currently differs from the MIT claim in the article, so verify the exact artifact and license rather than carrying over the family label. FLUX schnell and dev differ. Open-weight rights do not grant free hosted compute or permission to use another provider's free API commercially. Do not treat estimated quantized weight sizes as total RAM needs; evaluate runtime overhead and device limits. No automatic model downloads, CDN execution, new hosted compute, Raspberry Pi dependency or unapproved provider activation. Before importing a derivative, pin immutable revision and artifact hashes, inspect license/notice and code dependencies, verify local-only execution, provide explicit size/download consent, device storage/memory checks, offline and failure tests, benchmark roles, real-device results. Start with small text and speech models in user-device browser runtimes; larger text/vision and image models only on suitable hardware. Existing browser-managed LanguageModel route is separate and not evidence that any listed exact model runs. Hosted candidates remain subject to issue #54.
