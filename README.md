# growthdosage

Read. Tick. Track. Continue.

A responsive Bible reading app with a public welcome page, a private reading dashboard, **Google OAuth**, per-reader database records, automatic saving, and recovery for interrupted saves.

## Welcome and account access

- `/` introduces the app and offers **Sign in** or **Create account**, both through Google. A first Google sign-in creates the reader's account; returning readers use the same account.
- `/dashboard` contains the complete reading tracker. Its server-rendered page requires a valid session before returning any dashboard content. Signed-out visitors opening this URL return to the welcome page.
- A reader with a valid session who opens `/` goes straight to `/dashboard`. Successful Google sign-in also ends there.
- The dashboard shows the reader's name and a sign-out control. It no longer includes guest browsing or repeated sign-in prompts.
- The persistent session lasts 90 days and renews during normal use, at most once per day. Closing a normal browser window does not sign the reader out. Sign-out revokes access immediately; long inactivity, removed browser cookies, or private browsing can require another sign-in.
- The browser checks the session on entry, return to the tab, reconnection, and periodically while visible. Only an explicit unauthorized response sends the reader back to sign-in; temporary network failures preserve pending reading changes.

Session cookies remain HttpOnly, SameSite=Lax, and Secure on HTTPS. `/auth/session` only accepts same-origin POST requests for an existing valid session. It cannot revive expired or revoked access, and renewal does not change the account or reading records.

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
4. Add `https://YOUR-PRODUCTION-DOMAIN/auth/google/callback` as the authorized redirect URI. For the existing Cloudflare deployment this is:

   `https://my-bible-journey.property-wea-9026.chatgpt.site/auth/google/callback`

5. Use a separate development OAuth project for local development. Register `http://localhost:3000/auth/google/callback` for Next.js, or `http://127.0.0.1:5173/auth/google/callback` for the Cloudflare preview.
6. Store `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as runtime environment variables, marking the secret as sensitive. Set `APP_URL` to the site's origin, without a path.
7. Redeploy after changing production environment variables. Publish the External audience for general access and complete Google's brand verification, including the public homepage, privacy policy, and domain ownership requirements. Google's test-user restriction has an exception for the basic sign-in scopes used here.

Only `openid email profile` is requested. Google passwords, access tokens, and refresh tokens are not retained. Until valid credentials are configured, the app honestly shows that Google sign-in is awaiting setup; no placeholder credentials enable real login.

Official guidance: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

## Deploy to Vercel

`vercel.json` selects the native Next.js build. The original `npm run build` still targets Cloudflare Workers.

### First deployment: get the URL

Import `Soulja22/growthdosage`, branch `main`, framework **Next.js**, root directory `./`, and Node **24.x**. Leave command/output overrides disabled so `vercel.json` supplies:

- Install: `npm ci`
- Build: `npm run build:vercel`
- Output: `.next`

No environment variables are required for this first deployment. The welcome page renders with sign-in disabled until setup is complete. Use the stable production domain Vercel assigns, not an individual deployment/preview URL, for Google OAuth.

### Connect persistent storage and Google

Create a hosted **libSQL** database (for example, a Turso libSQL database) and obtain its URL and database auth token. The driver is `@libsql/client`; choose the libSQL engine, not the newer Turso engine. See [Turso's Vercel guide](https://docs.turso.tech/integrations/vercel).

In Vercel **Settings → Environment Variables**, add these for **Production**:

| Variable | Value |
| --- | --- |
| `APP_URL` | Your stable HTTPS production origin, with no path |
| `TURSO_DATABASE_URL` | Your remote `libsql://...` database URL |
| `TURSO_AUTH_TOKEN` | Database auth token (sensitive) |
| `GOOGLE_CLIENT_ID` | Your Web application OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret (sensitive) |

Register `APP_URL` followed by `/auth/google/callback` in Google, then redeploy the latest `main` commit. The Vercel build applies versioned database migrations before compiling. Subsequent builds preserve existing data. Use separate development database/OAuth credentials for preview deployments.

Vercel cannot use the Sites-managed D1 binding. A new libSQL database starts empty; the original D1 records remain unchanged. Existing reading records are **not automatically copied** between databases. Local database files are rejected on Vercel because its serverless filesystem is not durable storage.

### Next.js development

Use Node 24.x and `npm ci`. Copy `.env.example` to `.env.local`; configure a development database and Google client. You may use `TURSO_DATABASE_URL=file:./growthdosage.db` locally without a database token. Apply migrations with `node --env-file=.env.local scripts/migrate-libsql.mjs`, then run `npm run dev:vercel`. Next.js reads `.env.local` automatically.

`npm run build:vercel` produces a standard `.next` application; `npm run start:vercel` serves it. For local production builds, apply migrations with the `--env-file` command above first; Vercel supplies its configured variables directly during deployment.

## Cloudflare development

Requires Node.js 24.x. Run:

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
npm run lint
npm run build:vercel
npm run typecheck
npm run test:access
```

`test:access` runs against the existing Next.js production build. It starts its own localhost server, creates and migrates a temporary SQLite database, seeds local test sessions, and removes the fixture afterward. It checks public/private page separation (including React Server Component responses), returning-reader redirects, per-account access, remembered-session renewal, and sign-out without changing saved readings. It refuses hosted targets and does not need Google credentials or browser automation.

For local browser/API integration checks, run `npm start -- --port 8787 --var APP_URL:http://127.0.0.1:8787 --var GOOGLE_CLIENT_ID:local-test-client --var GOOGLE_CLIENT_SECRET:local-test-only`, and run `node tests/integration.mjs`. These tests require Playwright and installed Microsoft Edge; `PLAYWRIGHT_MODULE` can point to a bundled Playwright package. They seed test sessions only into the local D1 file and never target production. Stop other previews that use the same database before running them.

Security tests verify Google JWT signatures and claims, state/nonce/PKCE handling, replay prevention, browser binding, session hashing/expiry, rolling renewal, revocation races, and sign-out. Tracker tests cover per-account isolation, automatic saving, refresh, interrupted-save recovery, mobile layout, and completion rules. Database tests cover libSQL migrations, transaction rollback, returned rows, and session expiry. Run `npm run build` separately to check the Cloudflare build.

For Next.js integration checks, migrate a disposable local libSQL file, start `npm run start:vercel -- --hostname 127.0.0.1 --port 3000` with `APP_URL=http://localhost:3000`, `TURSO_DATABASE_URL=file:./outputs/vercel-test.db`, and non-secret test values for the Google variables. Run `tests/integration.mjs` with `TEST_BASE_URL=http://localhost:3000` and `TEST_SQLITE_PATH=outputs/vercel-test.db`. Use `localhost` in browser requests because Next.js normalizes loopback request URLs to it. Tests seed local hashed sessions without any production authentication bypass. The suite refuses remote test targets.

## Deployment and storage

The current Vercel deployment is [growthdosage.vercel.app](https://growthdosage.vercel.app/) and uses the remote libSQL database configured in Vercel. The original Sites/Cloudflare deployment remains supported; `.openai/hosting.json` preserves its existing Site/D1 identity, and hosted migrations are applied during publication. Keep those identities when updating either deployment. Source is available at [Soulja22/growthdosage](https://github.com/Soulja22/growthdosage).

Production settings are `APP_URL`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET`; store real values only in the hosting secret manager. Never commit downloaded OAuth credentials, `.dev.vars`, local database files, sessions, or generated outputs.

Google's immutable subject ID keys each reader's data. Sessions use random opaque tokens in HttpOnly, Secure, SameSite cookies; only token hashes are stored in the database. Old records from the original sign-in provider are preserved in the database and are not automatically joined by email. Any transfer of existing records requires verification of both accounts.
