# Hosted security release gate
Scope: service-level regression tests using synthetic credentials and a mocked provider transport. No real provider requests or charges. This is not proof of production account-level billing or HTTP/OAuth session isolation.
Before public activation:
- Require reviewed exact model/account/credential nonbillable authorization and provider-enforced no-spend evidence. Disable any route that cannot establish it; operator flags alone are not external proof.
- Verify zero allowance, missing consent, wrong identity, duplicate approvals, invalid credentials, concurrency, stale sessions and no automatic paid fallback. Test actual deployed identity boundary with two authorized test accounts, including logout, token/session expiry, cookie attributes, CSRF, cross-account requests and concurrent access; do not use customer prompts.
- Reconcile actual deployment SHA with all passing checks and verify notices are reachable from the final deployed build. Confirm every runnable artifact's license and bundled notice coverage.
- Independent reviewer must inspect code and configuration and document findings before release. A successful mocked test cannot certify live billing or a real OAuth deployment. Keep release status blocked until these gates are evidenced.
