-- LONG HAUL backend — D1 schema (migration 0001)
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, pw TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Owner-Operator',
  xp INTEGER NOT NULL DEFAULT 0, money INTEGER NOT NULL DEFAULT 5000,
  jobs_done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES users(email),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, from_city TEXT NOT NULL, to_city TEXT NOT NULL,
  cargo TEXT NOT NULL, miles INTEGER NOT NULL, pay INTEGER NOT NULL, xp INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', driver TEXT
);
CREATE TABLE IF NOT EXISTS convoys (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, route TEXT NOT NULL DEFAULT 'Texas',
  max_drivers INTEGER NOT NULL DEFAULT 12, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS convoy_members (
  convoy_id TEXT NOT NULL REFERENCES convoys(id), email TEXT NOT NULL,
  PRIMARY KEY (convoy_id, email)
);
INSERT OR IGNORE INTO jobs (id,title,from_city,to_city,cargo,miles,pay,xp) VALUES
 ('job-1','Dry Van — Dallas to Houston','Dallas, TX','Houston, TX','dry-van',239,1850,120),
 ('job-2','Refrigerated — Fort Worth to Austin','Fort Worth, TX','Austin, TX','refrigerated',190,1620,105),
 ('job-3','Flatbed Steel — Houston to San Antonio','Houston, TX','San Antonio, TX','flatbed',197,2100,140),
 ('job-4','Tanker Fuel — Midland to El Paso','Midland, TX','El Paso, TX','tanker',305,2950,190),
 ('job-5','Livestock — Amarillo to Lubbock','Amarillo, TX','Lubbock, TX','livestock',124,1400,95),
 ('job-6','Heavy Equipment — Dallas to Oklahoma City','Dallas, TX','Oklahoma City, OK','heavy-equipment',206,3400,230),
 ('job-7','Dry Van — San Antonio to Laredo','San Antonio, TX','Laredo, TX','dry-van',154,1280,85),
 ('job-8','Refrigerated — Houston to New Orleans','Houston, TX','New Orleans, LA','refrigerated',348,3100,205);
INSERT OR IGNORE INTO convoys (id,name,route,max_drivers) VALUES
 ('convoy-1','Texas Convoy','Dallas → Houston',12),
 ('convoy-2','Gulf Tankers','Houston → New Orleans',8);
