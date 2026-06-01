const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

router.post('/token', (req, res) => {
  const { email, password, api_key } = req.body;
  let user;
  if (api_key) {
    user = db.prepare('SELECT * FROM users WHERE api_key = ?').get(api_key);
  } else {
    user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
  }
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const plan = db.prepare('SELECT * FROM plans WHERE name = ?').get(user.plan);
  if (!plan.api_access) return res.status(403).json({ error: 'API access requires Pro plan' });

  const token = jwt.sign({ id: user.id, email: user.email, scope: 'api' }, process.env.JWT_SECRET, { expiresIn: '365d' });
  res.json({ token, plan: user.plan });
});

router.post('/shorten', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const plan = db.prepare('SELECT * FROM plans WHERE name = ?').get(user.plan);
  if (!plan.api_access) return res.status(403).json({ error: 'API access requires Pro plan' });

  const linkCount = db.prepare('SELECT COUNT(*) as count FROM links WHERE user_id = ?').get(user.id).count;
  if (linkCount >= plan.max_links) {
    return res.status(403).json({ error: 'Link limit reached' });
  }

  const { url, slug: customSlug } = req.body;
  if (!url) return res.status(400).json({ error: 'url is required' });

  let originalUrl = url;
  if (!/^https?:\/\//i.test(originalUrl)) originalUrl = 'https://' + originalUrl;

  let slug = customSlug;
  if (!slug) {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    slug = '';
    for (let i = 0; i < 6; i++) slug += chars[Math.floor(Math.random() * chars.length)];
    while (db.prepare('SELECT id FROM links WHERE slug = ?').get(slug)) {
      slug = '';
      for (let i = 0; i < 6; i++) slug += chars[Math.floor(Math.random() * chars.length)];
    }
  }

  const id = uuidv4();
  db.prepare('INSERT INTO links (id, user_id, original_url, slug) VALUES (?, ?, ?, ?)').run(id, req.user.id, originalUrl, slug);
  db.prepare('UPDATE users SET links_used = links_used + 1 WHERE id = ?').run(req.user.id);

  res.json({
    id,
    slug,
    short_url: `${process.env.SITE_URL || 'http://localhost:3000'}/${slug}`,
    original_url: originalUrl
  });
});

router.get('/links', authMiddleware, (req, res) => {
  const links = db.prepare('SELECT id, slug, original_url, title, is_active, total_clicks, created_at FROM links WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json({ links });
});

router.get('/links/:slug/stats', authMiddleware, (req, res) => {
  const link = db.prepare('SELECT * FROM links WHERE slug = ? AND user_id = ?').get(req.params.slug, req.user.id);
  if (!link) return res.status(404).json({ error: 'Link not found' });

  const totalClicks = db.prepare('SELECT COUNT(*) as count FROM clicks WHERE link_id = ?').get(link.id).count;
  const clicksByDay = db.prepare(`
    SELECT date(timestamp, 'unixepoch') as date, COUNT(*) as count
    FROM clicks WHERE link_id = ? AND timestamp > ?
    GROUP BY date ORDER BY date ASC
  `).all(link.id, Math.floor(Date.now() / 1000) - 30 * 86400);
  const browsers = db.prepare('SELECT browser, COUNT(*) as count FROM clicks WHERE link_id = ? GROUP BY browser ORDER BY count DESC').all(link.id);
  const referers = db.prepare('SELECT referer, COUNT(*) as count FROM clicks WHERE link_id = ? GROUP BY referer ORDER BY count DESC LIMIT 10').all(link.id);

  res.json({ totalClicks, clicksByDay, browsers, referers });
});

module.exports = router;
