# Model Gateway marketing website

Independent public Next.js App Router / Tailwind frontend. Existing root Vercel application and its OAuth callbacks are unchanged. The shared Vercel release stages this static export under /marketing/ without changing the operational application's root URL. A separate project remains an optional future hosting arrangement. No new paid services are assumed.

Local: use Node 24, run npm install from marketing, then npm run dev or npm run build (static output: out/). Generate and review the dependency lockfile before release.

All workspace links target https://elephantgateway.com/. Explore Models scrolls to the marketing model-library section; the library and developer CTAs open the operational workspace because it has no verified deep-link contract.

The diagrams are original illustrative UI schematics, not screenshots or measured results. Original designer assets were not supplied as repository files. Replace these after review. Status qualifications reflect documented limitations; verify them against current production before public release. Live authorization, hosted inference, automated build execution, and direct repository writes are not certified.

Remaining release gates: dependency lockfile, production build, mobile and desktop browser QA, accessibility checks, CTA destination checks, combined-output browser QA, production verification. Operational app styling is a separate gated change because published assets are manifest-hash verified.

## Shared Vercel deployment

The existing Vercel project can serve the independent static export at `/marketing/`. `scripts/build-vercel-public.mjs` stages unchanged operational assets at the root and marketing at its own path. OAuth callback URLs, backend routes and the GitHub Pages release remain unchanged. No extra hosting project is needed. The two experiences share an origin in this deployment; they are not separate security origins. Marketing does not access application credentials or storage. CI checks the combined output before release.

The custom domain is the intended public address; retain the original Vercel alias during transition. Update and verify the GitHub OAuth app callback registration for the new origin before declaring sign-in migrated. Host-only session cookies do not transfer between domains.
