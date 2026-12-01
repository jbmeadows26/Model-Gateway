# Vercel + Neon hosted candidate

The approved host is now Vercel Hobby for personal/noncommercial use only. The dedicated Git-linked project is model-gateway and its production origin is https://model-gateway-two.vercel.app. Neon Free project Model Gateway uses an isolated gateway database and restricted gateway_runtime read/write role. Runtime-only sensitive variables are configured for DATABASE_URL and GATEWAY_VAULT_KEY; direct inference remains disabled. GitHub OAuth credentials are not registered yet. The current GitHub Pages site remains unchanged and independently deployed. No commercial production use on Hobby, paid plan upgrades, or paid inference is authorized.

The Vercel handler is under api/gateway/[...path].mjs and the storage adapter under backend/neon-store.mjs. Production health verifies actual database connectivity. It reports configuration, not integration. Login requests are capped globally per hour, and expired rows are cleaned in bounded batches at login. Scheduled cleanup, live OAuth, frontend wiring and provider inference still require verification. The Netlify instructions below are historical alternative design notes, not the selected deployment path.

# Model Gateway hosted backend — staged pilot

The existing GitHub Pages deployment is unchanged. This branch adds a separate Netlify-hosted candidate that serves the same static workspace and a same-origin /api/gateway/* serverless API. Serving both on one HTTPS origin avoids cross-site session cookies on iOS Safari. No site has been created, no OAuth application registered, no provider credential acquired and no live inference attempted. Do not point users to it until configured and verified.

## Hosting decision
Netlify's current credit-based Free plan has a 300-credit monthly hard cap and pauses sites when exhausted (https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/). Verify actual account plan, storage/function quotas and no paid add-ons before provisioning. The connected Supabase organizations already contain two projects each; do not repurpose Eastern Axis or Personal Intelligence or delete a project. Retain GitHub Pages as the existing public release and rollback path. This proposed host has not been approved or connected yet.

## Deployment order
1. Create a dedicated Free Netlify site linked to this repository, validate the host plan and deploy a preview. Use the exact assigned HTTPS origin, with separate staging/production credentials and stores. Never enable auto recharge or paid services.
2. Register a GitHub OAuth application with exact callback https://<assigned-host>/api/gateway/callback. Do not request repository access. This application proves Gateway identity only, not Copilot inference. Register distinct OAuth clients for staging/production.
3. Configure runtime-only environment variables GATEWAY_ORIGIN, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and GATEWAY_VAULT_KEY (32 random bytes, base64 encoded). Never put these values in Git, client-side JS, build output, screenshots, prompts or logs. Rotate the vault key with existing sessions invalidated and old encrypted records removed. No provider credential is embedded in this repository.
4. Keep GATEWAY_DIRECT_PILOT=false until authorized operator reviews provider account billing settings and approves a specific user credential fingerprint. GATEWAY_FREE_APPROVALS is JSON keyed by stable github:<numeric id> and provider, with keySha256 and expires (epoch milliseconds). A user's assertion alone cannot authorize a key. Approved credentials must remain on a non-billable plan; disable and revoke approval immediately if plan changes. This is a restricted pilot, not a proof of provider-enforced zero billing. Direct DeepSeek/xAI APIs are excluded because zero-cost access is not established.
5. Wire existing workspace actions to same-origin authenticated routes after backend verification; preserve the approved visual layout. Frontend wiring has not been added in this branch. Perform real mobile and desktop sign-in, provider authorization, actual inference, rendered response, logout and revocation, then record evidence before any integration badge is changed.

## API
- GET /api/gateway/health (configuration presence only)
- GET /api/gateway/login → GitHub OAuth with server-bound PKCE/state
- GET /api/gateway/callback → stable GitHub identity and opaque HttpOnly Secure first-party session; OAuth identity token discarded
- GET /api/gateway/session → session status only
- POST /api/gateway/connect {provider, key, confirmNonBillable:true} → exact eligible catalog, encrypted credential held in server storage
- POST /api/gateway/models {provider}
- POST /api/gateway/infer {provider, model, prompt, consent:true} → actual fixed provider endpoint, no fallback, bounded input/output
- POST /api/gateway/disconnect {provider}
- POST /api/gateway/logout

Session and credential expiry is one hour; disconnect/logout deletes current session credentials. Expired records not revisited by a browser require a scheduled, bounded store cleanup before public onboarding; no automatic expired-record purge is claimed. Per-user/provider atomic hourly operation cap is implemented; unauthenticated abuse protection and global resource limits still need review. No email-based linking, no provider subscription implication from GitHub sign-in. Groq and Gemini are direct key pilot adapters only. GitHub Copilot SDK runtime and authorized inference, Google OAuth registration and inference scopes, ChatGPT remotely hosted eligibility, Anthropic and other delegated providers are still outstanding. Netlify Functions SDK/runtime bundling, dependency lockfile, real store concurrency, provider model identity behavior and live deployment require verification. Fixture tests do not certify any provider integration or actual billing.

## Private bug reports
POST /api/gateway/bug-report accepts only area, description (up to 1200 characters) and optional browser family/viewport from the hosted or GitHub Pages origin. No login required; no prompt or credentials collected automatically. It returns a reference only after a successful atomic write to the existing restricted Neon store. Private reports expire after 30 days; bounded cleanup runs on intake/login. Global limit: 20 accepted attempts per hour (not a complete anti-spam guarantee). Operator inbox via an authorized connection to the dedicated database: SELECT key, value, expires_at FROM gateway_store WHERE key LIKE 'bug-report/%' AND expires_at > now() ORDER BY expires_at DESC. Do not include secrets or personal data. Public GitHub issues and local downloads remain optional. A fixture pass does not verify actual production storage.
