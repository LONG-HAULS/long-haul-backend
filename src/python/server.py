#!/usr/bin/env python3
"""LONG HAUL backend — Python standard library mirror of the Node API.
In-memory store for local dev; production is Cloudflare Worker + D1."""
import hashlib, hmac, json, os, re, secrets
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs

PORT = int(os.environ.get("PORT", "8800"))
ORIGIN = os.environ.get("CORS_ORIGIN", "*")
HERE = os.path.dirname(os.path.abspath(__file__))
JOBS = [dict(j, status="open", driver=None)
        for j in json.load(open(os.path.join(HERE, "../shared/jobs.json")))]
USERS, SESSIONS = {}, {}
CONVOYS = [
    {"id": "convoy-1", "name": "Texas Convoy", "route": "Dallas → Houston", "maxDrivers": 12, "members": []},
    {"id": "convoy-2", "name": "Gulf Tankers", "route": "Houston → New Orleans", "maxDrivers": 8, "members": []},
]
ROLES = ["Owner-Operator", "Company Driver", "Convoy Leader", "Heavy Haul Specialist"]

def hash_pw(pw, salt):
    return hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1, dklen=64).hex()
def pub(u):
    return {"name": u["name"], "email": u["email"], "role": u["role"], "xp": u["xp"],
            "money": u["money"], "level": 1 + u["xp"] // 500, "jobsDone": u["jobsDone"]}
def new_session(email):
    t = secrets.token_hex(32)
    SESSIONS[hashlib.sha256(t.encode()).hexdigest()] = email
    return t

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.end_headers(); self.wfile.write(b)
    def do_OPTIONS(self): self.send_json(204, {})
    def body(self):
        try: return json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        except Exception: return {}
    def auth(self):
        t = self.headers.get("Authorization", "").replace("Bearer ", "")
        email = SESSIONS.get(hashlib.sha256(t.encode()).hexdigest()) if t else None
        return USERS.get(email) if email else None
    def do_GET(self): self.route("GET")
    def do_POST(self): self.route("POST")
    def route(self, method):
        u = urlparse(self.path); p, q = u.path, parse_qs(u.query)
        try:
            if p == "/health":
                return self.send_json(200, {"ok": True, "service": "long-haul-backend", "runtime": "python",
                                            "jobs": len(JOBS), "convoys": len(CONVOYS)})
            if p == "/api/auth/register" and method == "POST":
                d = self.body(); email = d.get("email", "")
                if not d.get("name") or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email) or len(d.get("password", "")) < 8:
                    return self.send_json(422, {"error": "Name, valid email, and 8+ character password required."})
                if email in USERS: return self.send_json(409, {"error": "Email already registered."})
                salt = secrets.token_hex(16)
                user = {"name": d["name"], "email": email, "salt": salt, "pw": hash_pw(d["password"], salt),
                        "role": d.get("role") if d.get("role") in ROLES else ROLES[0],
                        "xp": 0, "money": 5000, "jobsDone": 0}
                USERS[email] = user
                return self.send_json(201, {"token": new_session(email), "user": pub(user)})
            if p == "/api/auth/login" and method == "POST":
                d = self.body(); user = USERS.get(d.get("email", ""))
                if not user or not hmac.compare_digest(hash_pw(d.get("password", ""), user["salt"]), user["pw"]):
                    return self.send_json(401, {"error": "Wrong email or password."})
                return self.send_json(200, {"token": new_session(user["email"]), "user": pub(user)})
            if p == "/api/auth/logout" and method == "POST":
                t = self.headers.get("Authorization", "").replace("Bearer ", "")
                SESSIONS.pop(hashlib.sha256(t.encode()).hexdigest(), None)
                return self.send_json(200, {"ok": True})
            if p == "/api/auth/me":
                user = self.auth()
                return self.send_json(200, {"user": pub(user)}) if user else self.send_json(401, {"error": "Login required."})
            if p == "/api/jobs" and method == "GET":
                cargo = q.get("cargo", [None])[0]
                return self.send_json(200, {"jobs": [j for j in JOBS if not cargo or j["cargo"] == cargo]})
            m = re.match(r"^/api/jobs/([\w-]+)/(accept|complete)$", p)
            if m and method == "POST":
                user = self.auth()
                if not user: return self.send_json(401, {"error": "Login required."})
                job = next((j for j in JOBS if j["id"] == m.group(1)), None)
                if not job: return self.send_json(404, {"error": "Job not found."})
                if m.group(2) == "accept":
                    if job["status"] != "open": return self.send_json(409, {"error": "Job already taken."})
                    job["status"], job["driver"] = "active", user["email"]
                else:
                    if job["status"] != "active" or job["driver"] != user["email"]:
                        return self.send_json(409, {"error": "You do not have this job active."})
                    job["status"] = "done"; user["money"] += job["pay"]; user["xp"] += job["xp"]; user["jobsDone"] += 1
                return self.send_json(200, {"job": job, "user": pub(user)})
            if p == "/api/convoys" and method == "GET":
                return self.send_json(200, {"convoys": [dict(c, drivers=len(c["members"])) for c in CONVOYS]})
            if p == "/api/convoys" and method == "POST":
                user = self.auth()
                if not user: return self.send_json(401, {"error": "Login required."})
                d = self.body()
                if len(d.get("name", "")) < 3: return self.send_json(422, {"error": "Convoy name needs 3+ characters."})
                c = {"id": "convoy-" + secrets.token_hex(4), "name": d["name"], "route": d.get("route", "Texas"),
                     "maxDrivers": min(40, max(2, d.get("maxDrivers", 12))), "members": [user["email"]]}
                CONVOYS.append(c)
                return self.send_json(201, {"convoy": dict(c, drivers=1)})
            m = re.match(r"^/api/convoys/([\w-]+)/join$", p)
            if m and method == "POST":
                user = self.auth()
                if not user: return self.send_json(401, {"error": "Login required."})
                c = next((x for x in CONVOYS if x["id"] == m.group(1)), None)
                if not c: return self.send_json(404, {"error": "Convoy not found."})
                if user["email"] not in c["members"]:
                    if len(c["members"]) >= c["maxDrivers"]: return self.send_json(409, {"error": "Convoy is full."})
                    c["members"].append(user["email"])
                return self.send_json(200, {"convoy": dict(c, drivers=len(c["members"]))})
            if p == "/api/servers":
                return self.send_json(200, {"servers": [{"id": c["id"], "name": c["name"], "route": c["route"],
                    "players": len(c["members"]), "maxPlayers": c["maxDrivers"]} for c in CONVOYS]})
            return self.send_json(404, {"error": "Not found."})
        except Exception:
            return self.send_json(500, {"error": "Server error."})

if __name__ == "__main__":
    print(f"LONG HAUL backend (python) on :{PORT}")
    HTTPServer(("0.0.0.0", PORT), H).serve_forever()
