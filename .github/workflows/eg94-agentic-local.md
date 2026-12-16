---
description: EG94 local agentic execution qualification, no repository mutations
on:
  workflow_dispatch:
permissions:
  contents: read
engine:
  id: eg94-local
  model: qwen2.5-coder-1.5b
  model-catalog: false
  env:
    # gh-aw v1.4.8 supports this override in its activation OAuth check.
    # Explicitly empty, never a secret or a hosted provider credential.
    COPILOT_GITHUB_TOKEN: "${{ '' }}"
imports:
  - shared/eg94-local-engine.md
network:
  allowed: []
safe-outputs:
  create-issue: false
  staged: true
  threat-detection:
    engine: false
    steps:
      - name: Deny all publication until independent detector is qualified
        run: exit 1
timeout-minutes: 15
max-turns: 1
---
# Bounded engineering assignment
Investigate the isolated supervisor parallel collection defect. Generate only the requested function; do not execute generated code or modify repository files. The trusted verifier owns test execution and all acceptance decisions. Do not access credentials, external providers, arbitrary shell commands, production or customer data.
