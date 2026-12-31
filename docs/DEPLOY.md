# Deploy
## Cloudflare Worker + D1 (production)
1. `wrangler d1 create long-haul-db` → paste the printed `database_id` into `src/cloudflare/wrangler.toml` (an ID, not a secret).
2. `npm run db:migrate` — applies `src/cloudflare/migrations/0001_init.sql` (users, sessions, jobs, convoys + seed jobs/convoys).
3. `npm run deploy:cloudflare` — deploys Worker `long-haul-api`.
4. Verify `https://long-haul-api.areturns13.workers.dev/health` → `{ok:true, runtime:"cloudflare-d1", jobs:8, convoys:2}`.
5. Point the game at it: set the API base in long-haul-game to the Worker URL. CORS allows `https://long-hauls.github.io` (var in wrangler.toml).

## Local
- Node: `npm start` (:8799) · Python: `npm run start:python` (:8800) · Tests: `npm test`
- Node/Python data is in memory — restart clears accounts/jobs. D1 is the persistent store.
