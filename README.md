# LONG HAUL — Backend

Backend for [LONG HAUL](https://github.com/LONG-HAULS/long-haul-game), the American trucking game.
Separate repo from the game, as planned: this is authentication, jobs, convoys, and server list.
No secrets in this repo — copy `.env.example` to `.env` locally / set secrets on the host.

## Three ways to run the same API
| Runtime | Start | Port |
|---|---|---|
| Node (zero dependencies) | `npm start` | 8799 |
| Python (standard library) | `npm run start:python` | 8800 |
| Cloudflare Worker + D1 | `npm run deploy:cloudflare` | workers.dev |

Cloudflare is the production path: Worker API + D1 database (`long-haul-db`),
migrations in `src/cloudflare/migrations/`. Node/Python keep data in memory
(restart clears it) for local dev and tests.

## API
`GET /health` · `POST /api/auth/register|login|logout` · `GET /api/auth/me`
`GET /api/jobs?cargo=dry-van` · `POST /api/jobs/:id/accept|complete` (login)
`GET|POST /api/convoys` · `POST /api/convoys/:id/join` (login)
`GET /api/servers`

Full reference: [docs/API.md](docs/API.md) · Auth: [docs/AUTH.md](docs/AUTH.md) · Deploy: [docs/DEPLOY.md](docs/DEPLOY.md)

## Tests
`npm test` — boots Node + Python servers and runs the full flow against both.
