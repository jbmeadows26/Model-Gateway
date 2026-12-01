# Model Gateway architecture and competitive reference register

User-provided references, 2026-12-01. These are design inputs, not approved paid services, deployed features, current free-tier claims, or proof of integration. Preserve independent identity, exact-model consent, no additional spend/paid fallback, provider restrictions, privacy, a compact single-screen workspace and one coherent PR per milestone.

| Reference | Design lesson | Disposition |
|---|---|---|
| [Temporal](https://temporal.io) | Durable state, retries, checkpoints, activity idempotency | Local encrypted journal and disabled-by-default hosted stepwise encrypted state with CAS; unattended execution and reconciliation remain |
| [LangGraph](https://www.langchain.com/langgraph) | Stateful graphs, conditional routing, human approvals | Bounded DAG/role workflows, local-check conditions, dispatch budgets, distinct dependency reviewer policy and portable configuration templates; richer branch joins and approval gates remain |
| [UiPath](https://www.uipath.com) | Reusable workflows, human intervention, auditability | Templates exist; visual editor and governed handoffs remain |
| [AWS Bedrock AgentCore](https://aws.amazon.com/bedrock/agentcore/) | Agent identity, tools, observability, evaluations | Existing scoped automation identity; granular agent/tool policies and traces remain |
| [Google Vertex AI / agent platform](https://cloud.google.com/vertex-ai), [ADK](https://google.github.io/adk-docs/) | Agent Studio, SDK, interoperability and evaluation | Research interoperability and test harnesses; version/branding needs validation |
| [IBM watsonx Orchestrate](https://www.ibm.com/products/watsonx-orchestrate) | Governance, centralized orchestration and agent lifecycle | Local agent capability allowlist, expiry, bounded calls and content-free audit; enterprise policy and permissions remain candidates |
| [OpenRouter](https://openrouter.ai), [Requesty](https://www.requesty.ai/), [Portkey](https://portkey.ai/), [LiteLLM](https://docs.litellm.ai/) | Unified interfaces, catalog adapters, fallback, observability | Existing registry, native adapters and bounded failover; evaluate licenses and actual authorization |
| [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/) | Rate limiting, caching, gateway telemetry | Competitive reference only; no adoption authorized |
| [Martian](https://gateway-docs.withmartian.com/), [Unify.ai](https://unify.ai/) | Quality-aware routing and benchmarking | Scoped exact-output benchmark runner, time-bounded operator-reviewed exact-route evidence and per-run performance coverage; live benchmark and cost verification remain |
| [Eden AI](https://www.edenai.co/) | Multimodal catalog and routing | Compare coverage; separate media approvals remain mandatory |
| [Together AI](https://www.together.ai/), [Fireworks](https://fireworks.ai/), [Groq](https://groq.com/) | Hosted open-weight inference | Native adapters present; live access and billing evidence outstanding |
| [DeepInfra](https://deepinfra.com/), [Hyperbolic](https://www.hyperbolic.xyz/), [Hugging Face](https://huggingface.co/docs/inference-providers/), [Vercel AI Gateway](https://vercel.com/ai-gateway) | Additional inference or aggregation options | Research candidates only; verify terms, exact routes, authorization and costs |

## Prioritized gaps
1. P0 recovery: local opt-in response replay, crash ambiguity handling, no duplicate dispatch; then hosted durable state with tenant isolation, leases, expiry, revocation, cancel/resume UI and explicit approval for uncertain retries.
2. P0 access: verify live nonbillable routes and commercial permission, model inventory versus actually callable models, independent provider authorization; no bypasses or silent fallback.
3. P1 orchestration: conditional graphs, typed stage results, independent validation and approval gates, bounded revision loops, reusable templates and project-scoped context. Do not treat a model's critique as verification.
4. P1 routing and AgentOps: bounded native benchmark runner and private per-run outcome/time/token coverage implemented; independently verified task success, live performance and actual cost remain. Quality threshold before optimizing cost per verified task. Report missing costs as unknown; no cost/quality rankings from names alone.
5. P2 interoperability: local read-only MCP stdio and A2A direct-message pilot with explicit capability allowlist, expiry and bounded calls; remote adapters, developer SDK, tenant separation and independently verified interoperability remain.
6. P2 governance: agent identity, per-tool permissions, approvals, redacted traces, retention/export/delete and team policy. Keep the UI compact and disclose advanced controls progressively.

## Acceptance
For each milestone, require exact head CI, negative-path tests, no new paid infrastructure or secret leakage, independent acceptance evidence, and a distinction between implemented, fixture-verified and production-verified. For recovery, confirm persisted intent before a dispatch, exact binding, no replay after policy change, no duplicate calls for completed requests, unknown-outcome halt, safe concurrency, explicit private retention, and no automatic live execution. Local journal is not Temporal-equivalent distributed execution; no unattended hosted execution, automatic retries after ambiguous responses or guaranteed exactly-once provider semantics. Hosted manual resume is a disabled-by-default pilot requiring live verification. Local journal encryption is implemented; encrypted final reports, key lifecycle and production evidence remain outstanding.
