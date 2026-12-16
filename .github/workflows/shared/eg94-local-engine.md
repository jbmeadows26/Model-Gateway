---
engine:
  id: eg94-local
  display-name: Elephant Gateway local CPU coder
  version: "1.0.0"
  description: Bounded credential-free local inference candidate
  runtime-id: eg94-local
  experimental: true
  provider:
    name: local
  behaviors:
    execution:
      command-name: node
      args:
        - .engineering/control-plane/agentic-local-runner.mjs
      step-name: Execute bounded local coding candidate
      write-timestamp: true
    capabilities:
      max-turns: true
---
Local model only. No provider keys, hosted fallback, GitHub tools, safe-output writes or arbitrary shell execution. This definition is a compiler-qualification candidate and must not be activated before the generated workflow is audited.
