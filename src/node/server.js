// LONG HAUL backend — Node, zero dependencies. In-memory store for local dev;
// production runs on Cloudflare Worker + D1 (src/cloudflare/).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = process.env.PORT || 8799;
const ORIGIN = process.env.CORS_ORIGIN || '*';
const jobsSeed = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../shared/jobs.json'), 'utf8'));

const users = new Map();      // email -> user
const sessions = new Map();   // tokenHash -> email
const jobs = jobsSeed.map(j => ({ ...j, status: 'open', driver: null }));
const convoys = [
  { id: 'convoy-1', name: 'Texas Convoy', route: 'Dallas → Houston', maxDrivers: 12, members: [] },
  { id: 'convoy-2', name: 'Gulf Tankers', route: 'Houston → New Orleans', maxDrivers: 8, members: [] },
];
const ROLES = ['Owner-Operator', 'Company Driver', 'Convoy Leader', 'Heavy Haul Specialist'];

const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const tokenHash = t => crypto.createHash('sha256').update(t).digest('hex');
const pub = u => ({ name: u.name, email: u.email, role: u.role, xp: u.xp, money: u.money, level: 1 + Math.floor(u.xp / 500), jobsDone: u.jobsDone });

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(JSON.stringify(obj));
}
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });
function authUser(req) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const email = t && sessions.get(tokenHash(t));
  return email ? users.get(email) : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  if (req.method === 'OPTIONS') return send(res, 204, {});
  try {
    if (p === '/health') return send(res, 200, { ok: true, service: 'long-haul-backend', runtime: 'node', jobs: jobs.length, convoys: convoys.length });
    if (p === '/api/auth/register' && req.method === 'POST') {
      const { name, email, password, role } = await body(req);
      if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '') || (password || '').length < 8)
        return send(res, 422, { error: 'Name, valid email, and 8+ character password required.' });
      if (users.has(email)) return send(res, 409, { error: 'Email already registered.' });
      const salt = crypto.randomBytes(16).toString('hex');
      const u = { name, email, salt, pw: hashPw(password, salt), role: ROLES.includes(role) ? role : ROLES[0], xp: 0, money: 5000, jobsDone: 0 };
      users.set(email, u);
      const token = crypto.randomBytes(32).toString('hex'); sessions.set(tokenHash(token), email);
      return send(res, 201, { token, user: pub(u) });
    }
    if (p === '/api/auth/login' && req.method === 'POST') {
      const { email, password } = await body(req); const u = users.get(email || '');
      if (!u || hashPw(password || '', u.salt) !== u.pw) return send(res, 401, { error: 'Wrong email or password.' });
      const token = crypto.randomBytes(32).toString('hex'); sessions.set(tokenHash(token), email);
      return send(res, 200, { token, user: pub(u) });
    }
    if (p === '/api/auth/logout' && req.method === 'POST') {
      sessions.delete(tokenHash((req.headers.authorization || '').replace('Bearer ', '')));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/auth/me') { const u = authUser(req); return u ? send(res, 200, { user: pub(u) }) : send(res, 401, { error: 'Login required.' }); }
    if (p === '/api/jobs' && req.method === 'GET') {
      const cargo = url.searchParams.get('cargo');
      return send(res, 200, { jobs: jobs.filter(j => !cargo || j.cargo === cargo) });
    }
    const jm = p.match(/^\/api\/jobs\/([\w-]+)\/(accept|complete)$/);
    if (jm && req.method === 'POST') {
      const u = authUser(req); if (!u) return send(res, 401, { error: 'Login required.' });
      const job = jobs.find(j => j.id === jm[1]); if (!job) return send(res, 404, { error: 'Job not found.' });
      if (jm[2] === 'accept') {
        if (job.status !== 'open') return send(res, 409, { error: 'Job already taken.' });
        job.status = 'active'; job.driver = u.email;
      } else {
        if (job.status !== 'active' || job.driver !== u.email) return send(res, 409, { error: 'You do not have this job active.' });
        job.status = 'done'; u.money += job.pay; u.xp += job.xp; u.jobsDone++;
      }
      return send(res, 200, { job, user: pub(u) });
    }
    if (p === '/api/convoys' && req.method === 'GET')
      return send(res, 200, { convoys: convoys.map(c => ({ ...c, drivers: c.members.length })) });
    if (p === '/api/convoys' && req.method === 'POST') {
      const u = authUser(req); if (!u) return send(res, 401, { error: 'Login required.' });
      const { name, route, maxDrivers } = await body(req);
      if (!name || name.length < 3) return send(res, 422, { error: 'Convoy name needs 3+ characters.' });
      const c = { id: 'convoy-' + crypto.randomBytes(4).toString('hex'), name, route: route || 'Texas', maxDrivers: Math.min(40, Math.max(2, maxDrivers || 12)), members: [u.email] };
      convoys.push(c); return send(res, 201, { convoy: { ...c, drivers: 1 } });
    }
    const cm = p.match(/^\/api\/convoys\/([\w-]+)\/join$/);
    if (cm && req.method === 'POST') {
      const u = authUser(req); if (!u) return send(res, 401, { error: 'Login required.' });
      const c = convoys.find(x => x.id === cm[1]); if (!c) return send(res, 404, { error: 'Convoy not found.' });
      if (!c.members.includes(u.email)) {
        if (c.members.length >= c.maxDrivers) return send(res, 409, { error: 'Convoy is full.' });
        c.members.push(u.email);
      }
      return send(res, 200, { convoy: { ...c, drivers: c.members.length } });
    }
    if (p === '/api/servers')
      return send(res, 200, { servers: convoys.map(c => ({ id: c.id, name: c.name, route: c.route, players: c.members.length, maxPlayers: c.maxDrivers })) });
    return send(res, 404, { error: 'Not found.' });
  } catch (e) { return send(res, 500, { error: 'Server error.' }); }
});
server.listen(PORT, () => console.log(`LONG HAUL backend (node) on :${PORT}`));
