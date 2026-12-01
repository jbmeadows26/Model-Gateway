# Local agent interoperability pilot

This release exposes three deterministic, read-only tools: inspect_source, validate_workflow, plan_workflow. They do not read files, execute code, launch providers, make outbound network requests, modify repositories, or grant access. No new dependencies or hosted endpoints.

## Operator policy

Explicitly set GATEWAY_LOCAL_AGENT_ENABLED=true, GATEWAY_LOCAL_AGENT_TOOLS to a comma-separated allowlist, GATEWAY_LOCAL_AGENT_EXPIRES to an epoch-millisecond timestamp no more than 24 hours in the future, and optionally GATEWAY_LOCAL_AGENT_MAX_CALLS (1–100, default 30). Policy is process-local and expires; restart is a new operator-authorized session, not a durable global quota. Do not grant agents shell or filesystem access merely to use these tools. Audit records go to stderr (tool identifier, outcome, timestamp, count; no inputs, responses or credentials). Clients may independently retain transcripts.

## MCP stdio

Run node scripts/mcp-local.mjs with the explicit policy above. Configure an MCP client to launch the absolute path with Node 24 and that environment. Supports the 2025-11-25 initialize/initialized handshake, ping, tools/list and tools/call over newline-delimited JSON-RPC 2.0. Unknown methods and unauthorized calls fail closed. No server/discover (2026 stateless lifecycle), resources, prompts, streaming, sampling or remote MCP transport. Clients need legacy handshake support. No external client compatibility certification yet.

Reference: https://modelcontextprotocol.io/specification/2025-11-25

## A2A local development adapter

Set the same policy and a dedicated random 32-byte base64url token in GATEWAY_LOCAL_A2A_TOKEN; optionally set GATEWAY_LOCAL_A2A_PORT (default 43118). Run node scripts/a2a-local.mjs. Binds only 127.0.0.1. Discover via authenticated GET /.well-known/agent-card.json. POST /rpc with Authorization: Bearer <token>, Content-Type: application/json and A2A-Version: 1.0. Example JSON body:

```json
{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"local-1","role":"ROLE_USER","parts":[{"text":"{\"tool\":\"plan_workflow\",\"arguments\":{\"kind\":\"engineering\"}}"}]}}}
```

Returns a direct agent Message carrying the deterministic tool result, not a persisted Task. Only standalone single text parts containing the documented tool request are supported; no task continuation, streaming, push, external URL/file parts or arbitrary tool requests. Rejects browser origins, non-loopback Host and forwarded requests. This is a local development subset, not a complete A2A 1.0 implementation or a production TLS/OAuth service. Never expose via a tunnel, reverse proxy or public interface. No independent A2A client certification.

Reference: https://a2a-protocol.org/latest/specification/

## Remaining gates

External tools, outbound MCP clients, authenticated remote A2A, durable agent identity, team permissions, project-context sharing, multi-tenant audit and real inference each require separate reviewed authorization and isolation. A local tool result never certifies code, quality, delivery, model availability or billing. Fixture QA runs without provider calls or new infrastructure.

## Scoped project context
Two optional tools, list_project_context and read_project_context, expose only operator-pinned entries from an encrypted local reference bundle. They require a separate explicit scope; existing tool permissions do not grant context access. See [Project context pilot](PROJECT-CONTEXT.md) for configuration and revocation limitations. Client retention and onward sharing are not controlled by these adapters.
