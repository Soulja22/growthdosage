# growthdosage implementation notes

See README.md for Google OAuth configuration, development, tests, and deployment.

- `lib/plan.ts`: immutable version-one assignment IDs, canonical books, and progress calculations.
- `lib/google-auth.ts`: Google authorization code flow with PKCE, single-use browser-bound state, nonce and verified ID tokens; database-backed opaque sessions.
- `lib/runtime-env.ts`: Next.js/Vercel environment and remote libSQL connection. Cloudflare builds alias this to `runtime-env.cloudflare.ts` for the existing D1 binding.
- `lib/libsql-database.ts`: prepared statements and atomic write batches using the same SQL as D1.
- `vercel.json`: selects `build:vercel`, native Next.js output, and npm's lockfile install. No credentials are needed for the first signed-out deployment.
- `scripts/migrate-libsql.mjs`: applies existing versioned migrations to the Vercel database when configured. It does not copy data from D1.
- `app/auth.ts`: reads only the validated session cookie, never ChatGPT or caller-supplied identity headers.
- `app/api/progress/route.ts`: account-scoped, same-origin JSON writes with revision checks and idempotent retry handling.
- `app/journey.tsx`: single-page UI, per-account pending-write recovery, automatic saving, and continuation from the earliest unfinished day.
- `drizzle/0000_*`: original reader/progress tables; immutable applied migration.
- `drizzle/0001_*`: additive Google account, OAuth attempt, and session tables. Original records remain intact.

The 360-day schedule intentionally repeats chapters after each testament completes, as selected by the user. The original exact-once schedule requirement was superseded; all 1,189 unique chapters are still covered.

The local test suite simulates Google responses using test RSA keys and tests the production flow without a test authentication endpoint. Real Google authorization requires the owner's OAuth client and an interactive Google account sign-in; it cannot be claimed verified from local tests alone.
