// LONG HAUL backend — Cloudflare Worker + D1 (production).
// Same API as src/node/server.js and src/python/server.py. No secrets in code:
// CORS_ORIGIN is a var in wrangler.toml; D1 binding is DB.
const ROLES = ['Owner-Operator', 'Company Driver', 'Convoy Leader', 'Heavy Haul Specialist'];
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
async function hashPw(pw, salt) { // PBKDF2 — Workers has no scrypt
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' }, key, 256));
}
const pub = u => ({ name: u.name, email: u.email, role: u.role, xp: u.xp, money: u.money,
  level: 1 + Math.floor(u.xp / 500), jobsDone: u.jobs_done });
const jobOut = j => ({ id: j.id, title: j.title, from: j.from_city, to: j.to_city, cargo: j.cargo,
  miles: j.miles, pay: j.pay, xp: j.xp, status: j.status, driver: j.driver });

export default {
  async fetch(req, env) {
    const origin = env.CORS_ORIGIN || '*';
    const send = (code, obj) => new Response(JSON.stringify(obj), { status: code, headers: {
      'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' } });
    const url = new URL(req.url), p = url.pathname, db = env.DB;
    if (req.method === 'OPTIONS') return send(204, {});
    const body = async () => { try { return await req.json(); } catch { return {}; } };
    const authUser = async () => {
      const t = (req.headers.get('Authorization') || '').replace('Bearer ', '');
      if (!t) return null;
      return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.email=s.email WHERE s.token_hash=?')
        .bind(await sha256(t)).first();
    };
    const newSession = async email => {
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      await db.prepare('INSERT INTO sessions (token_hash,email) VALUES (?,?)').bind(await sha256(token), email).run();
      return token;
    };
    try {
      if (p === '/health') {
        const j = await db.prepare('SELECT COUNT(*) n FROM jobs').first();
        const c = await db.prepare('SELECT COUNT(*) n FROM convoys').first();
        return send(200, { ok: true, service: 'long-haul-backend', runtime: 'cloudflare-d1', jobs: j.n, convoys: c.n });
      }
      if (p === '/api/auth/register' && req.method === 'POST') {
        const { name, email, password, role } = await body();
        if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '') || (password || '').length < 8)
          return send(422, { error: 'Name, valid email, and 8+ character password required.' });
        if (await db.prepare('SELECT email FROM users WHERE email=?').bind(email).first())
          return send(409, { error: 'Email already registered.' });
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        await db.prepare('INSERT INTO users (email,name,salt,pw,role) VALUES (?,?,?,?,?)')
          .bind(email, name, salt, await hashPw(password, salt), ROLES.includes(role) ? role : ROLES[0]).run();
        const u = await db.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
        return send(201, { token: await newSession(email), user: pub(u) });
      }
      if (p === '/api/auth/login' && req.method === 'POST') {
        const { email, password } = await body();
        const u = await db.prepare('SELECT * FROM users WHERE email=?').bind(email || '').first();
        if (!u || await hashPw(password || '', u.salt) !== u.pw)
          return send(401, { error: 'Wrong email or password.' });
        return send(200, { token: await newSession(email), user: pub(u) });
      }
      if (p === '/api/auth/logout' && req.method === 'POST') {
        const t = (req.headers.get('Authorization') || '').replace('Bearer ', '');
        await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(t)).run();
        return send(200, { ok: true });
      }
      if (p === '/api/auth/me') { const u = await authUser();
        return u ? send(200, { user: pub(u) }) : send(401, { error: 'Login required.' }); }
      if (p === '/api/jobs' && req.method === 'GET') {
        const cargo = url.searchParams.get('cargo');
        const rows = cargo
          ? await db.prepare('SELECT * FROM jobs WHERE cargo=? ORDER BY pay DESC').bind(cargo).all()
          : await db.prepare('SELECT * FROM jobs ORDER BY pay DESC').all();
        return send(200, { jobs: rows.results.map(jobOut) });
      }
      const jm = p.match(/^\/api\/jobs\/([\w-]+)\/(accept|complete)$/);
      if (jm && req.method === 'POST') {
        const u = await authUser(); if (!u) return send(401, { error: 'Login required.' });
        const job = await db.prepare('SELECT * FROM jobs WHERE id=?').bind(jm[1]).first();
        if (!job) return send(404, { error: 'Job not found.' });
        if (jm[2] === 'accept') {
          const r = await db.prepare("UPDATE jobs SET status='active',driver=? WHERE id=? AND status='open'")
            .bind(u.email, job.id).run();
          if (!r.meta.changes) return send(409, { error: 'Job already taken.' });
        } else {
          const r = await db.prepare("UPDATE jobs SET status='done' WHERE id=? AND status='active' AND driver=?")
            .bind(job.id, u.email).run();
          if (!r.meta.changes) return send(409, { error: 'You do not have this job active.' });
          await db.prepare('UPDATE users SET money=money+?,xp=xp+?,jobs_done=jobs_done+1 WHERE email=?')
            .bind(job.pay, job.xp, u.email).run();
        }
        const freshJob = await db.prepare('SELECT * FROM jobs WHERE id=?').bind(job.id).first();
        const freshUser = await db.prepare('SELECT * FROM users WHERE email=?').bind(u.email).first();
        return send(200, { job: jobOut(freshJob), user: pub(freshUser) });
      }
      if (p === '/api/convoys' && req.method === 'GET') {
        const rows = await db.prepare(`SELECT c.*, COUNT(m.email) drivers FROM convoys c
          LEFT JOIN convoy_members m ON m.convoy_id=c.id GROUP BY c.id`).all();
        return send(200, { convoys: rows.results.map(c => ({ id: c.id, name: c.name, route: c.route,
          maxDrivers: c.max_drivers, drivers: c.drivers })) });
      }
      if (p === '/api/convoys' && req.method === 'POST') {
        const u = await authUser(); if (!u) return send(401, { error: 'Login required.' });
        const { name, route, maxDrivers } = await body();
        if (!name || name.length < 3) return send(422, { error: 'Convoy name needs 3+ characters.' });
        const id = 'convoy-' + hex(crypto.getRandomValues(new Uint8Array(4)));
        const max = Math.min(40, Math.max(2, maxDrivers || 12));
        await db.batch([
          db.prepare('INSERT INTO convoys (id,name,route,max_drivers) VALUES (?,?,?,?)').bind(id, name, route || 'Texas', max),
          db.prepare('INSERT INTO convoy_members (convoy_id,email) VALUES (?,?)').bind(id, u.email)]);
        return send(201, { convoy: { id, name, route: route || 'Texas', maxDrivers: max, drivers: 1 } });
      }
      const cm = p.match(/^\/api\/convoys\/([\w-]+)\/join$/);
      if (cm && req.method === 'POST') {
        const u = await authUser(); if (!u) return send(401, { error: 'Login required.' });
        const c = await db.prepare('SELECT * FROM convoys WHERE id=?').bind(cm[1]).first();
        if (!c) return send(404, { error: 'Convoy not found.' });
        const n = await db.prepare('SELECT COUNT(*) n FROM convoy_members WHERE convoy_id=?').bind(c.id).first();
        const mine = await db.prepare('SELECT email FROM convoy_members WHERE convoy_id=? AND email=?').bind(c.id, u.email).first();
        if (!mine && n.n >= c.max_drivers) return send(409, { error: 'Convoy is full.' });
        await db.prepare('INSERT OR IGNORE INTO convoy_members (convoy_id,email) VALUES (?,?)').bind(c.id, u.email).run();
        const after = await db.prepare('SELECT COUNT(*) n FROM convoy_members WHERE convoy_id=?').bind(c.id).first();
        return send(200, { convoy: { id: c.id, name: c.name, route: c.route, maxDrivers: c.max_drivers, drivers: after.n } });
      }
      if (p === '/api/servers') {
        const rows = await db.prepare(`SELECT c.*, COUNT(m.email) players FROM convoys c
          LEFT JOIN convoy_members m ON m.convoy_id=c.id GROUP BY c.id`).all();
        return send(200, { servers: rows.results.map(c => ({ id: c.id, name: c.name, route: c.route,
          players: c.players, maxPlayers: c.max_drivers })) });
      }
      return send(404, { error: 'Not found.' });
    } catch (e) { return send(500, { error: 'Server error.' }); }
  }
};
