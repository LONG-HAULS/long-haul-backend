// Boots Node + Python backends and runs the same full flow against both.
// Also checks the Cloudflare Worker/migration files exist and parse.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert';

const root = new URL('..', import.meta.url).pathname;
let passed = 0;
const ok = (name, cond) => { assert(cond, name); passed++; console.log('ok -', name); };

async function flow(base, label) {
  const j = async (method, path, body, token) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    return [r.status, await r.json().catch(() => ({}))];
  };
  let [s, d] = await j('GET', '/health');
  ok(`${label} health`, s === 200 && d.ok && d.jobs === 8);
  [s, d] = await j('POST', '/api/auth/register', { name: 'Ji', email: 'ji@test.com', password: 'longhaul1', role: 'Convoy Leader' });
  ok(`${label} register`, s === 201 && d.token && d.user.money === 5000 && d.user.role === 'Convoy Leader');
  const token = d.token;
  [s] = await j('POST', '/api/auth/register', { name: 'Ji', email: 'ji@test.com', password: 'longhaul1' });
  ok(`${label} duplicate 409`, s === 409);
  [s] = await j('POST', '/api/auth/login', { email: 'ji@test.com', password: 'wrong-pass' });
  ok(`${label} wrong password 401`, s === 401);
  [s, d] = await j('GET', '/api/auth/me', null, token);
  ok(`${label} me`, s === 200 && d.user.level === 1);
  [s, d] = await j('GET', '/api/jobs?cargo=tanker');
  ok(`${label} jobs filter`, s === 200 && d.jobs.length === 1 && d.jobs[0].cargo === 'tanker');
  [s] = await j('POST', '/api/jobs/job-1/accept');
  ok(`${label} accept needs login`, s === 401);
  [s, d] = await j('POST', '/api/jobs/job-1/accept', {}, token);
  ok(`${label} accept job`, s === 200 && d.job.status === 'active');
  [s, d] = await j('POST', '/api/jobs/job-1/complete', {}, token);
  ok(`${label} complete pays`, s === 200 && d.user.money === 6850 && d.user.xp === 120 && d.user.jobsDone === 1);
  [s, d] = await j('POST', '/api/convoys', { name: 'Lone Star Run', route: 'Dallas → El Paso', maxDrivers: 10 }, token);
  ok(`${label} create convoy`, s === 201 && d.convoy.drivers === 1);
  const cid = d.convoy.id;
  [s, d] = await j('POST', `/api/convoys/${cid}/join`, {}, token);
  ok(`${label} rejoin no double`, s === 200 && d.convoy.drivers === 1);
  [s, d] = await j('GET', '/api/servers');
  ok(`${label} servers real counts`, s === 200 && d.servers.some(x => x.id === cid && x.players === 1));
  [s] = await j('POST', '/api/auth/logout', {}, token);
  [s] = await j('GET', '/api/auth/me', null, token);
  ok(`${label} logout ends session`, s === 401);
}

const procs = [
  spawn('node', ['src/node/server.js'], { cwd: root, env: { ...process.env, PORT: '28799' } }),
  spawn('python3', ['src/python/server.py'], { cwd: root, env: { ...process.env, PORT: '28800' } }),
];
try {
  await new Promise(r => setTimeout(r, 1200));
  await flow('http://localhost:28799', 'node');
  await flow('http://localhost:28800', 'python');
  // Cloudflare files present + sane (no live deploy in tests)
  const worker = fs.readFileSync(root + 'src/cloudflare/index.js', 'utf8');
  const sql = fs.readFileSync(root + 'src/cloudflare/migrations/0001_init.sql', 'utf8');
  const toml = fs.readFileSync(root + 'src/cloudflare/wrangler.toml', 'utf8');
  ok('cloudflare worker routes', worker.includes('/api/convoys') && worker.includes('env.DB'));
  ok('d1 migration tables+seed', sql.includes('CREATE TABLE IF NOT EXISTS users') && sql.includes("'job-8'"));
  ok('wrangler d1 binding', toml.includes('binding = "DB"') && toml.includes('long-haul-db'));
  ok('no secrets in repo', !/sk-|ghp_|AKIA|password\s*=\s*["'][^"']+["']/.test(worker + sql + toml));
  console.log(`\n${passed}/${passed} tests passed`);
} finally { procs.forEach(p => p.kill()); }
