const express = require('express');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

const STRIPE_KEY = process.env.STRIPE_SECRET_KEY;
let stripe = null;
if (STRIPE_KEY && STRIPE_KEY !== 'sk_live_xxx') {
  stripe = require('stripe')(STRIPE_KEY);
}

router.get('/pricing', (req, res) => {
  const plans = db.prepare('SELECT * FROM plans ORDER BY price_monthly ASC').all();
  res.render('pricing', { plans });
});

router.post('/create-checkout-session', authMiddleware, async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Payment not configured. Set STRIPE_SECRET_KEY in .env' });

  const { plan } = req.body;
  const planData = db.prepare('SELECT * FROM plans WHERE name = ?').get(plan);
  if (!planData || planData.price_monthly === 0) return res.status(400).json({ error: 'Invalid plan' });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  try {
    let customerId = user.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email, metadata: { user_id: user.id } });
      customerId = customer.id;
      db.prepare('UPDATE users SET stripe_customer_id = ? WHERE id = ?').run(customerId, user.id);
    }

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [{ price_data: { currency: 'usd', product_data: { name: `LinkSaaS ${planData.name} Plan` }, unit_amount: planData.price_monthly, recurring: { interval: 'month' } }, quantity: 1 }],
      success_url: `${process.env.SITE_URL || 'http://localhost:3000'}/dashboard?upgraded=true`,
      cancel_url: `${process.env.SITE_URL || 'http://localhost:3000'}/pricing`,
      metadata: { user_id: user.id, plan: planData.name }
    });

    res.json({ url: session.url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/stripe-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

  const sig = req.headers['stripe-signature'];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.status(400).json({ error: 'Invalid signature' });
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const { user_id, plan } = session.metadata;
    db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(plan, user_id);
  }

  if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
    const sub = event.data.object;
    const customerId = sub.customer;
    const status = sub.status;
    if (status === 'canceled' || status === 'unpaid' || status === 'past_due') {
      db.prepare('UPDATE users SET plan = ? WHERE stripe_customer_id = ?').run('free', customerId);
    } else if (status === 'active' || status === 'trialing') {
      const items = sub.items.data;
      const productName = items[0]?.plan?.nickname || '';
      const planRow = db.prepare('SELECT name FROM plans ORDER BY price_monthly DESC').all();
      for (const p of planRow) {
        if (productName.toLowerCase().includes(p.name)) {
          db.prepare('UPDATE users SET plan = ? WHERE stripe_customer_id = ?').run(p.name, customerId);
          break;
        }
      }
    }
  }

  res.json({ received: true });
});

router.get('/upgrade', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const plans = db.prepare('SELECT * FROM plans ORDER BY price_monthly ASC').all();
  res.render('upgrade', { user, plans });
});

router.post('/portal', authMiddleware, async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user.stripe_customer_id) return res.status(400).json({ error: 'No subscription found' });
  try {
    const session = await stripe.billingPortal.sessions.create({ customer: user.stripe_customer_id, return_url: `${process.env.SITE_URL || 'http://localhost:3000'}/dashboard` });
    res.json({ url: session.url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
