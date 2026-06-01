const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, 'linksaas.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT 'free',
    stripe_customer_id TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    links_used INTEGER NOT NULL DEFAULT 0,
    clicks_used INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS links (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT DEFAULT '',
    original_url TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    total_clicks INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_links_user_id ON links(user_id);
  CREATE INDEX IF NOT EXISTS idx_links_slug ON links(slug);
  CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

  CREATE TABLE IF NOT EXISTS clicks (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL,
    timestamp INTEGER NOT NULL DEFAULT (unixepoch()),
    ip TEXT DEFAULT '',
    referer TEXT DEFAULT '',
    user_agent TEXT DEFAULT '',
    country TEXT DEFAULT '',
    browser TEXT DEFAULT '',
    os TEXT DEFAULT '',
    device TEXT DEFAULT '',
    FOREIGN KEY (link_id) REFERENCES links(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_clicks_link_id ON clicks(link_id);
  CREATE INDEX IF NOT EXISTS idx_clicks_timestamp ON clicks(timestamp);

  CREATE TABLE IF NOT EXISTS plans (
    name TEXT PRIMARY KEY,
    max_links INTEGER NOT NULL,
    max_clicks INTEGER NOT NULL,
    price_monthly INTEGER NOT NULL,
    api_access INTEGER NOT NULL DEFAULT 0,
    custom_slug INTEGER NOT NULL DEFAULT 0
  );
`);

const insertPlan = db.prepare(`INSERT OR IGNORE INTO plans VALUES (?, ?, ?, ?, ?, ?)`);
insertPlan.run('free', 10, 1000, 0, 0, 0);
insertPlan.run('pro', 500, 50000, 900, 1, 1);
insertPlan.run('business', 99999, 999999, 2900, 1, 1);

module.exports = db;
