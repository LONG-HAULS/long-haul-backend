# LONG HAUL Backend API
Base URL (production): `https://long-haul-api.areturns13.workers.dev` (after deploy)
Local: Node `http://localhost:8799`, Python `http://localhost:8800`. All JSON. Login routes need `Authorization: Bearer <token>`.

| Method | Route | Login | What |
|---|---|---|---|
| GET | `/health` | no | `{ok, runtime, jobs, convoys}` |
| POST | `/api/auth/register` | no | `{name,email,password,role?}` → 201 `{token,user}`; 409 duplicate; 422 invalid |
| POST | `/api/auth/login` | no | `{email,password}` → `{token,user}`; 401 wrong |
| POST | `/api/auth/logout` | yes | ends session |
| GET | `/api/auth/me` | yes | `{user:{name,email,role,xp,money,level,jobsDone}}` |
| GET | `/api/jobs?cargo=dry-van` | no | job board; cargo: dry-van, refrigerated, flatbed, tanker, livestock, heavy-equipment |
| POST | `/api/jobs/:id/accept` | yes | open → active for you; 409 taken |
| POST | `/api/jobs/:id/complete` | yes | pays money + XP, jobsDone+1; 409 not yours |
| GET | `/api/convoys` | no | convoys with real driver counts |
| POST | `/api/convoys` | yes | `{name,route?,maxDrivers?}` create + join |
| POST | `/api/convoys/:id/join` | yes | join; 409 full |
| GET | `/api/servers` | no | server browser list (convoys = servers, real counts) |

Roles: Owner-Operator, Company Driver, Convoy Leader, Heavy Haul Specialist.
New drivers start with $5,000, 0 XP, level 1 (level = 1 + xp/500).
