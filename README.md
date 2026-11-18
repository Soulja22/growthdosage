# growthdosage

Read. Tick. Track. Continue.

A responsive, single-page Bible reading tracker with **Google OAuth**, per-reader database records, automatic saving, and recovery for interrupted saves.

## Reading plan

- 360 reading days, with four Old Testament chapters and one New Testament chapter per day.
- All 66 books and 1,189 unique chapters are covered.
- Each testament restarts after its final chapter: 1,800 assignments, including 611 repeat readings.
- Repeat assignments have independent checkboxes. Days advance only when their chapters are completed.

The repeated schedule was explicitly selected because 360 x 5 cannot cover 1,189 chapters exactly once. The canonical dataset itself contains every chapter exactly once.

## Google OAuth setup

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and select or create your Google Cloud project.
2. Set the app name to **growthdosage**, complete Branding, and choose External audience if anyone should be able to sign in.
3. Create an OAuth client with application type **Web application**.
4. Add this exact authorized redirect URI for the current deployment:

   `https://my-bible-journey.property-wea-9026.chatgpt.site/auth/google/callback`

5. For local development, also add `http://127.0.0.1:5173/auth/google/callback`.
6. Store `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as runtime environment variables, marking the secret as sensitive. Set `APP_URL` to the site's origin, without a path.
7. Redeploy after changing production environment variables. If Google lists the app as Testing, add test users; publish the OAuth app's audience when ready for general access.

Only `openid email profile` is requested. Google passwords, access tokens, and refresh tokens are not retained. Until valid credentials are configured, the app honestly shows that Google sign-in is awaiting setup; no placeholder credentials enable real login.

Official guidance: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

## Run locally

Requires Node.js 22.13 or newer. Run:

```sh
npm run install:ci
npm run build
```

Apply each local D1 migration once, in filename order:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_curvy_sunfire.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_orange_kitty_pryde.sql
```

Copy `.dev.vars.example` to `.dev.vars` and fill in your Google credentials. The local file is ignored by Git. Then run `npm run dev` and use the printed local URL. Match `APP_URL` and Google's authorized redirect URI exactly. The app uses real Google OAuth locally too; there is no deployed mock login or identity-header bypass.

## Test

```sh
npm test
npm run typecheck
npm run build
```

For local browser/API integration checks, run `npm start -- --port 8787 --var APP_URL:http://127.0.0.1:8787 --var GOOGLE_CLIENT_ID:local-test-client --var GOOGLE_CLIENT_SECRET:local-test-only`, and run `node tests/integration.mjs`. These tests require Playwright and installed Microsoft Edge; `PLAYWRIGHT_MODULE` can point to a bundled Playwright package. They seed test sessions only into the local D1 file and never target production. Stop other previews that use the same database before running them.

Security tests verify Google JWT signatures and claims, state/nonce/PKCE handling, replay prevention, browser binding, session hashing/expiry, and sign-out. Tracker tests cover per-account isolation, automatic saving, refresh, interrupted-save recovery, mobile layout, and completion rules.

## Deployment and storage

The current deployment uses Sites, Cloudflare Workers, and Cloudflare D1. `.openai/hosting.json` preserves the existing Site/database identity. Hosted migrations are applied during publication. Keep that identity when updating this deployment. Source is also available at [Soulja22/growthdosage](https://github.com/Soulja22/growthdosage).

Production settings are `APP_URL`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET`; store real values only in the hosting secret manager. Never commit downloaded OAuth credentials, `.dev.vars`, local database files, sessions, or generated outputs.

Google's immutable subject ID keys each reader's data. Sessions use random opaque tokens in HttpOnly, Secure, SameSite cookies; only token hashes are stored in D1. Old records from the original sign-in provider are preserved in the database and are not automatically joined by email. Any transfer of existing records requires verification of both accounts.


