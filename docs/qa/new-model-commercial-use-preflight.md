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
