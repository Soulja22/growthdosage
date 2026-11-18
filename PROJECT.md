# growthdosage implementation notes

See README.md for Google OAuth configuration, development, tests, and deployment.

- `lib/plan.ts`: immutable version-one assignment IDs, canonical books, and progress calculations.
- `lib/google-auth.ts`: Google authorization code flow with PKCE, single-use browser-bound state, nonce and verified ID tokens; database-backed opaque sessions.
- `app/auth.ts`: reads only the validated session cookie, never ChatGPT or caller-supplied identity headers.
- `app/api/progress/route.ts`: account-scoped, same-origin JSON writes with revision checks and idempotent retry handling.
- `app/journey.tsx`: single-page UI, per-account pending-write recovery, automatic saving, and continuation from the earliest unfinished day.
- `drizzle/0000_*`: original reader/progress tables; immutable applied migration.
- `drizzle/0001_*`: additive Google account, OAuth attempt, and session tables. Original records remain intact.

The 360-day schedule intentionally repeats chapters after each testament completes, as selected by the user. The original exact-once schedule requirement was superseded; all 1,189 unique chapters are still covered.

The local test suite simulates Google responses using test RSA keys and tests the production flow without a test authentication endpoint. Real Google authorization requires the owner's OAuth client and an interactive Google account sign-in; it cannot be claimed verified from local tests alone.
