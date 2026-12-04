# Production release preflight
This is a read-only release review gate, not a deployment or approval mechanism.
Run the regression suite:
```sh
node --test scripts/production-release-preflight.test.mjs
```
For an integrated candidate, obtain its immutable full Git SHA, run all required workflows on that exact SHA, and collect independent evidence for every manual gate listed in the script. Supply an evidence JSON outside the candidate tree (avoids a self-referential commit SHA). Each gate requires status "verified", candidateSha, reviewer, and HTTPS evidence reference. Never include credentials, private prompts, or production tokens.
```sh
node scripts/production-release-preflight.mjs "$CANDIDATE_SHA" "$EVIDENCE_FILE"
```
Set GITHUB_TOKEN through a read-only Actions permission or locally authorized read-only token. Exit 1 means stop. Exit 0 means eligible for release review only: references are assertions and must be independently opened and verified. No deployment, billing or provider calls.
## Promotion sequence
1. Integrate accepted dependency branches into a non-production candidate; resolve conflicts without dropping tests or changing authorized routes. Never merge partial work into main to trigger a release.
2. Run all required workflows against the final candidate SHA. Additional branch commits invalidate prior evidence. Confirm actual isolated deployment SHA and separate project; no production credentials there.
3. Review exact-SHA manual evidence, including physical devices, security/licensing, actual independent inference, zero-charge controls and owner visual acceptance. Confirm required Vercel deployment checks and branch protection before promotion.
4. Record current production deployment ID and verify rollback eligibility. Stage a production-environment build without assigning the domain where supported; verify exact build identity. Do not promote an isolated testing-project deployment.
5. Only after review and authorization, promote the verified production build, then verify canonical root, workspace, identity, model inference and error/charge controls. If any critical smoke test fails, restore the recorded known-good production deployment and verify aliases again.
Do not use this preflight to claim production readiness from individual PR successes. This change does not configure branch protection, Vercel checks or automatic promotion.
