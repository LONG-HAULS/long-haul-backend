# Auth
- Email + password. Passwords are salted and hashed (scrypt on Node/Python, PBKDF2-SHA256 100k on Cloudflare) — never stored or returned in plain text.
- Session token is random 32 bytes; only its SHA-256 hash is stored server-side. Send as `Authorization: Bearer <token>`.
- No secrets in this repo. `.env.example` lists names only (`PORT`, `CORS_ORIGIN`).
- Not yet: email verification, password reset (needs a mail sender), Google/GitHub OAuth (needs Ji's OAuth apps; secrets go in host env / `wrangler secret`, never chat or repo).
