const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

function generateSlug() {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let slug = '';
  for (let i = 0; i < 6; i++) slug += chars[Math.floor(Math.random() * chars.length)];
  return slug;
}

router.post('/links', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const plan = db.prepare('SELECT * FROM plans WHERE name = ?').get(user.plan);
  const linkCount = db.prepare('SELECT COUNT(*) as count FROM links WHERE user_id = ?').get(user.id).count;

  if (linkCount >= plan.max_links) {
    return res.status(403).json({ error: `Plan limit reached (${plan.max_links} links). Upgrade to create more.` });
  }

  const { url, slug: customSlug, title } = req.body;
  if (!url) return res.status(400).json({ error: 'URL is required' });

  let originalUrl = url;
  if (!/^https?:\/\//i.test(originalUrl)) originalUrl = 'https://' + originalUrl;

  let slug = customSlug;
  if (slug) {
    if (!plan.custom_slug) return res.status(403).json({ error: 'Custom slugs require Pro plan' });
    const existing = db.prepare('SELECT id FROM links WHERE slug = ?').get(slug);
    if (existing) return res.status(409).json({ error: 'Slug already taken' });
  } else {
    slug = generateSlug();
    while (db.prepare('SELECT id FROM links WHERE slug = ?').get(slug)) {
      slug = generateSlug();
    }
  }

  const id = uuidv4();
  db.prepare('INSERT INTO links (id, user_id, title, original_url, slug) VALUES (?, ?, ?, ?, ?)').run(id, req.user.id, title || '', originalUrl, slug);
  db.prepare('UPDATE users SET links_used = links_used + 1 WHERE id = ?').run(req.user.id);

  res.json({ id, slug, short_url: `${process.env.SITE_URL || 'http://localhost:3000'}/${slug}`, original_url: originalUrl });
});

router.put('/links/:id', authMiddleware, (req, res) => {
  const link = db.prepare('SELECT * FROM links WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!link) return res.status(404).json({ error: 'Link not found' });

  const { title, url, is_active } = req.body;
  const updates = [];
  const params = [];

  if (title !== undefined) { updates.push('title = ?'); params.push(title); }
  if (url !== undefined) { updates.push('original_url = ?'); params.push(url); }
  if (is_active !== undefined) { updates.push('is_active = ?'); params.push(is_active ? 1 : 0); }

  if (updates.length > 0) {
    updates.push('updated_at = unixepoch()');
    params.push(req.params.id);
    db.prepare(`UPDATE links SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...params, req.user.id);
  }

  res.json({ ok: true });
});

router.delete('/links/:id', authMiddleware, (req, res) => {
  const link = db.prepare('SELECT * FROM links WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!link) return res.status(404).json({ error: 'Link not found' });

  db.prepare('DELETE FROM links WHERE id = ?').run(req.params.id);
  db.prepare('UPDATE users SET links_used = links_used - 1 WHERE id = ?').run(req.user.id);
  res.json({ ok: true });
});

router.get('/links/:id/stats', authMiddleware, (req, res) => {
  const link = db.prepare('SELECT * FROM links WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!link) return res.status(404).json({ error: 'Link not found' });

  const totalClicks = db.prepare('SELECT COUNT(*) as count FROM clicks WHERE link_id = ?').get(req.params.id).count;
  const today = Math.floor(Date.now() / 1000) - 86400;
  const todayClicks = db.prepare('SELECT COUNT(*) as count FROM clicks WHERE link_id = ? AND timestamp > ?').get(req.params.id, today).count;
  const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  const weekClicks = db.prepare('SELECT COUNT(*) as count FROM clicks WHERE link_id = ? AND timestamp > ?').get(req.params.id, weekAgo).count;

  const browsers = db.prepare('SELECT browser, COUNT(*) as count FROM clicks WHERE link_id = ? GROUP BY browser ORDER BY count DESC').all(req.params.id);
  const referers = db.prepare('SELECT referer, COUNT(*) as count FROM clicks WHERE link_id = ? GROUP BY referer ORDER BY count DESC LIMIT 10').all(req.params.id);

  res.json({ totalClicks, todayClicks, weekClicks, browsers, referers });
});

module.exports = router;
