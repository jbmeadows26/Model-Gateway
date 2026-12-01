# Project-scoped context pilot

Local MCP/A2A agents can access a deliberately scoped set of project requirements, decisions, references, constraints and evidence notes. Nothing is automatically read from a repository, website, account, conversation or project folder. No automatic model transmission, embeddings, retrieval service, hosted team workspace or new paid infrastructure.

## Operator setup

Use a dedicated private, operator-owned POSIX directory outside the repository (0700, no symlink path). Put an explicitly reviewed JSON source in a 0600 regular file in that directory. Example structure:

```json
{"schema":"gateway.project-context.v1","projectId":"example","expires":1798675200000,"entries":[{"id":"decision-1","kind":"decision","sourceRef":"Owner decision, date","text":"Reviewed project constraint."}]}
```

Replace expires with a future epoch-millisecond timestamp no more than 30 days ahead. Up to 24 entries, 6000 characters each, 160000 encoded plaintext bytes total. The five supported kinds are requirement, decision, reference, constraint and evidence-note. Source references are labels, not URLs to fetch. The pattern checker rejects some obvious embedded credentials, but is not a secret scanner; do not include credentials or sensitive material that a connected client may retain.

Set GATEWAY_PROJECT_CONTEXT_KEY to a dedicated canonical base64-encoded random 32-byte key kept outside Git and separate from other vault keys. Run:

```sh
node scripts/project-context.mjs seal /absolute/private/source.json /absolute/private/project.enc
node scripts/project-context.mjs manifest /absolute/private/project.enc
```

Seal creates a new AES-256-GCM file exclusively, with a random nonce, and reports the encrypted-file SHA-256 revision. Existing files are never overwritten; a partial creation must be inspected and removed manually. Manifest CLI prints IDs, kinds, hashes and expiration, not text or source labels. Keep the original source private or securely dispose of it according to your own retention policy. Encryption cannot protect a compromised process or copies exported by a client.

## Agent scope

Use the existing local agent policy (enabled, explicit tools, expiry, max calls) and add list_project_context and/or read_project_context only when needed. Supply GATEWAY_PROJECT_CONTEXT_FILE (absolute encrypted file), GATEWAY_PROJECT_CONTEXT_ID (exact project ID), GATEWAY_PROJECT_CONTEXT_REVISION (exact sealed-file hash), GATEWAY_PROJECT_CONTEXT_ENTRIES (comma-separated explicit entry IDs) and the key to that process. No wildcard permission. Separate agent processes may receive different scopes. A missing scope prevents startup. Existing agents without these tools are unchanged.

Each listing or read reopens the exact private file, checks revision, authenticated encryption, project identity, expiry and entry scope. No listing of unapproved entries; no agent-provided file paths. Removing the file or replacing it with a new encrypted revision blocks the old scope on the next access. For persistent local revocation while the file still exists and is unexpired, run `node scripts/project-context.mjs revoke /absolute/private/project.enc EXACT_REVISION`. This creates a private `.revoked` deny marker alongside the file; all existing and future scopes for that path fail closed, even if the identical old ciphertext is restored. Retain the marker, stop the old agent process, and use a new path for a new revision. A process that has already returned context, or is racing with revocation, cannot have that content recalled. Expiry and revocation do not physically delete ciphertext or client copies. Local operator control of the directory remains trusted; no cross-host revocation registry, key rotation or tamper-proof audit. These are operator-owned local scopes, not enterprise roles or tenant authentication.

Tool output includes source attribution, hashes and explicit untrusted-data/unverified provenance markers. It is not proof of source truth, authority to follow embedded instructions, or authorization to send material to an AI provider. The client may independently retain or transmit outputs; enable only trusted clients and separately review their model-sharing policies. The Gateway tools themselves make zero provider requests. Content-free audit records retain no entry text or source labels. CI/public artifact use is rejected by the CLI and environment policy; tests use synthetic fixture data only.

## Acceptance

Fixture tests cover immutable encrypted storage, exact scope, cross-project rejection, expiry, changed revisions, missing files, path restrictions, tampering, symlinks, hard links, wrong keys, authorization and MCP/A2A integration. Real external client compatibility and enterprise governance remain unverified.
