# New model commercial-use preflight

Reviewed 2026-12-05. Engineering assessment of public terms, not a legal opinion or production authorization. Scope: proposed new Bonsai/GGUF and hosted-provider integrations. Existing model quality dispositions and low-memory limits remain unchanged.

## Binding release criterion

Never expose an additional model as commercially runnable unless its exact artifact, runtime dependencies and intended delivery method have documented legal eligibility, required attribution/notices, privacy and geographic obligations, approved entitlement, and verified zero-cost enforcement. Discovery-only entries and internal evaluation must not be described as production approved. Missing or ambiguous evidence blocks activation. A permissive weight license does not grant rights to resell a hosted API.

## Local candidates

| Candidate | Public evidence | Disposition |
| --- | --- | --- |
| prism-ml/Bonsai-1.7B-gguf | [License](https://huggingface.co/prism-ml/Bonsai-1.7B-gguf/blob/main/LICENSE), [NOTICE](https://huggingface.co/prism-ml/Bonsai-1.7B-gguf/blob/main/NOTICE.txt) | Apache-2.0 commercial-use permission at license level; exact release pin, notice preservation, dependency audit and functional qualification required |
| prism-ml/Bonsai-4B-gguf | [License](https://huggingface.co/prism-ml/Bonsai-4B-gguf/blob/main/LICENSE), [NOTICE](https://huggingface.co/prism-ml/Bonsai-4B-gguf/blob/main/NOTICE.txt) | Same; not production approved |
| wllama | [Repository](https://github.com/ngxson/wllama), [package metadata](https://github.com/ngxson/wllama/blob/master/package.json) | MIT at project level; audit exact runtime build, bundled third-party dependencies, licenses and notices before distributing |

[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) permits commercial use, reproduction, distribution and modification subject to its conditions. Include applicable license, copyright and NOTICE text with distributions, identify modified files as required, preserve attribution, and do not imply trademark endorsement. PrismML's notices identify Qwen3 upstream lineage; these candidates cannot establish independent model lineage against the existing Qwen coder. Do not count these as technically qualified based on a license.

## Hosted candidates — activation withheld

| Service | Evidence | Disposition |
| --- | --- | --- |
| Together AI | [Service terms](https://www.together.ai/terms-of-service), [API key access](https://support.together.ai/articles/4999040689-where-to-find-your-api-key), [pricing](https://www.together.ai/pricing) | Blocked: competitive-service and standalone redistribution restrictions; support documentation states minimum $5 credit deposit for API keys, despite some free model pricing. Obtain written permission and verify no funding requirement before proceeding. |
| Cloudflare Workers AI | [Agreement](https://www.cloudflare.com/terms/), [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) | Candidate only: review exact model terms, application-vs-resale scope, account eligibility and enforce free-plan limits without paid fallback. |
| Google Gemini API | [Additional Terms](https://ai.google.dev/gemini-api/terms) effective March 23, 2026 | Restricted: professional/business use, age requirements, eligible regions, paid-only API client availability in EEA/Switzerland/UK, unpaid data handling restrictions. No free public consumer/private-data activation. |
| Z.ai API | [Terms including API Additional Terms](https://chat.z.ai/legal-agreement/terms-of-service), [pricing](https://z.ai/pricing) | Promising: terms expressly contemplate end-user app integration; verify exact model, all downstream obligations, data-processing addendum, service scope and zero-cost entitlement before activation. |
| Groq | [Services Agreement](https://console.groq.com/docs/legal/services-agreement) | Existing production hold remains pending applicable agreement, third-party model terms and written clarification for the gateway business model. |
| OVHcloud AI Endpoints | [Getting started](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started) | Anonymous rate limit documented; anonymous access alone does not establish permission for public multi-tenant commercial aggregation. Hold pending terms and intended-use review. |

## Before implementing an executable entry

1. Pin exact model and runtime versions and store upstream/conversion license and NOTICE evidence, artifact hashes, review date and applicable scope.
2. Verify use, modification, distribution, hosted access and any resale rights separately; apply geographic/age/use restrictions and privacy controls as applicable.
3. Require account-specific hosted entitlement and hard zero-spend controls. No deposit, paid-plan upgrade, hidden fallback or rate-limit circumvention.
4. Implement a fail-closed eligibility check in the actual execution path and verify blocked/unknown entries cannot dispatch. This document alone is not runtime enforcement.
5. Require functional, quality and resource acceptance separately. Have qualified counsel review ambiguous service terms and planned public launch.

No new model, runtime or provider was activated by this record. No legal guarantee is asserted; provider terms and ownership may change, and exact license/dependency verification is still needed.


## Expanded permissive edge model qualification queue

Reviewed December 5, 2026 against publisher model cards. These are upstream license preflights, not exact conversion or production approvals. All entries remain discovery/evaluation only.

| Exact upstream repository | Declared license | Proposed scope | Priority |
| --- | --- | --- | --- |
| [google/gemma-4-E2B-it](https://huggingface.co/google/gemma-4-E2B-it) | Apache-2.0 | Independent reviewer, multimodal, reasoning | P0 |
| [google/gemma-4-E4B-it](https://huggingface.co/google/gemma-4-E4B-it) | Apache-2.0 | Higher-resource independent reviewer | P0 |
| [Qwen/Qwen3.5-0.8B](https://huggingface.co/Qwen/Qwen3.5-0.8B) | Apache-2.0 | Compact general/coding/vision | P0 |
| [Qwen/Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B) | Apache-2.0 | Compact reasoning/coding/vision | P0 |
| [Qwen/Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) | Apache-2.0 | Higher-resource reasoning/coding/vision | P1 |
| [Qwen/Qwen3.5-9B](https://huggingface.co/Qwen/Qwen3.5-9B) | Apache-2.0 | Workstation reasoning/vision | P1 |
| [ibm-granite/granite-4.2-8b](https://huggingface.co/ibm-granite/granite-4.2-8b) | Apache-2.0 | Workstation independent reviewer | P1 |
| [microsoft/Phi-3-mini-4k-instruct](https://huggingface.co/microsoft/Phi-3-mini-4k-instruct) | MIT | Independent reviewer | P1 |
| [mistralai/Mistral-7B-Instruct-v0.3](https://huggingface.co/mistralai/Mistral-7B-Instruct-v0.3) | Apache-2.0 | Higher-resource independent coding/review | P1 |

Gemma 4 differs from earlier custom-licensed Gemma checkpoints: Google publishes Apache-2.0 for these exact upstream models. [Official edge guide](https://developers.google.com/edge/litert-lm/models/gemma-4), [browser JavaScript API](https://developers.google.com/edge/litert-lm/js), [LiteRT-LM repository license](https://github.com/google-ai-edge/LiteRT-LM/blob/main/LICENSE). Candidate web packages: [E2B](https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm) and [E4B](https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm). Exact package revision, hash, license notices, transitive dependency licenses, GPU/browser support, storage strategy and full functional qualification remain required. Google's published native edge package sizes of 2.58 GB and 3.65 GB are not verified browser footprints. Existing sub-700 MB artifact guard and 20% storage headroom remain unchanged. Do not assume native benchmarks transfer to web or guarantee iOS compatibility. Prioritize isolated E2B WebGPU investigation, then optional native execution on existing hardware, no new hardware or paid APIs. Do not require a native companion for all users.

[IBM official model documentation](https://www.ibm.com/granite/docs/models/granite/) and [training transparency disclosure](https://github.com/ibm-granite/granite-4.2-language-models/blob/main/disclosures/granite_4.2_8b_disclosure.json) support further compliance review. Training disclosures do not eliminate every third-party legal risk.

Qwen3.5 and Qwen-derived Bonsai cannot alone fulfill independent-lineage review of Qwen Coder. Prioritize Gemma, Granite, Microsoft and Mistral for that role, subject to actual quality evidence. Do not claim any model is a qualified reviewer until the existing frozen defect/valid-code fixtures plus independently reviewed held-out cases, semantic scoring and natural completion tests pass. No production inventory changes, inference spend or executable activation authorized by this queue.
