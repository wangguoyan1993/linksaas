require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const billing = require('./routes/billing');
app.use('/stripe-webhook', express.raw({ type: 'application/json' }), billing);

app.use(express.json());

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100 });
app.use('/api', limiter);

app.use('/', require('./routes/auth'));
app.use('/', require('./routes/links'));
app.use('/', billing);
app.use('/api', require('./routes/api'));

const db = require('./db/init');
const { v4: uuidv4 } = require('uuid');

app.get('/:slug', (req, res) => {
  const link = db.prepare('SELECT * FROM links WHERE slug = ? AND is_active = 1').get(req.params.slug);
  if (!link) return res.status(404).render('404');

  const ua = require('ua-parser-js')(req.headers['user-agent'] || '');
  const clickId = uuidv4();
  db.prepare(`INSERT INTO clicks (id, link_id, ip, referer, user_agent, browser, os, device)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    clickId, link.id,
    req.ip || req.headers['x-forwarded-for'] || '',
    req.headers['referer'] || '',
    req.headers['user-agent'] || '',
    ua.browser.name || 'Unknown',
    ua.os.name || 'Unknown',
    ua.device.type || 'desktop'
  );
  db.prepare('UPDATE links SET total_clicks = total_clicks + 1 WHERE id = ?').run(link.id);
  db.prepare('UPDATE users SET clicks_used = clicks_used + 1 WHERE id = ?').run(link.user_id);

  res.redirect(301, link.original_url);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`LinkSaaS running on http://localhost:${PORT}`);
});
