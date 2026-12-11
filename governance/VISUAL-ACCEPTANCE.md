# Visual acceptance and testing release gate

Owner decision, December 3, 2026: 10/10 in every applicable category for new material visual changes. Earlier 8/10 thresholds are superseded. A perfect rating is an evidence-backed qualitative judgment, not a claim of identical pixels or model fixture values.

## Test environment
- Separate Vercel project: https://elephant-gateway-testing.vercel.app (prj_2IziE9jeSBACABKBWVPnpqBxQDX1).
- Initial deployment dpl_2GzoFdC8hud64yrG1eH1GL8fegsa, commit 92bd93f6d826e4ab7207ddae5e3a6df56d3bd651, READY per Vercel.
- Zero project environment variables at creation. No production Neon, vault keys, OAuth client, provider or billing credentials; hosted backend is intentionally unavailable. This is a visual/local testing environment, not yet authenticated staging.
- Deploy candidates explicitly to the testing project, not production and not every push. Confirm exact SHA and project. No new paid plan. Use clearly labeled Playwright synthetic fixtures for authenticated and completed-run testing until isolated backend credentials and storage are verified.
- Never point test auth at production, use real customer data, or treat test fixtures as live inference.

## Rubric
Evaluate applicable categories separately for marketing, desktop and mobile. Each must be 10/10; no averaging. Missing evidence is unverified, never a passing score. Explain nonapplicable categories.
1. Canonical artwork fidelity: exact approved mark, composition, proportions, crop and lighting.
2. Brand consistency: typography, palette, mark, copy and identity.
3. Layout and density: alignment, responsive proportions, spacing and balance.
4. Readability: contrast, typography, wrapping and hierarchy.
5. Marketing: responsive hero, truthful product preview, CTA and feature strip.
6. Desktop workflow: real selections, connected stages, full-width action, outcome and results.
7. Mobile workflow: usable task rail, immediate execution status, hit targets and no overflow.
8. Interaction/accessibility: keyboard, focus, dialogs, errors, empty/loading states, reduced motion.
9. Evidence and truth: actual responses and trace, no invented availability, approvals, metrics or execution.
10. Polish: no visible unintended discrepancies, seams, unfinished elements or regressions.

## Release checklist
Capture exact candidate SHA, Vercel test deployment ID, engine, viewport and state. Use actual browser captures at 1440x900, 390x844 and canonical 1672x941 marketing viewport plus short/landscape sizes; Chromium and WebKit. Retain signed-out, planned workflow and completed fixture screenshots and compare with the immutable original identified in ELEPHANT-GATEWAY-DESIGN.md. Record per-category reasons and evidence references, discrepancies and corrective actions. Re-capture on every material revision. Require all applicable scores 10/10, independent functional/accessibility/security tests, and explicit owner approval of actual screenshots before the normal merge/release. Do not silently replace the canonical artwork with the current site. No CI pass alone establishes a visual rating. No claim that this policy is a branch-protection or automated image-similarity gate.
