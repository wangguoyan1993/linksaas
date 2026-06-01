# LinkSaaS - Deployment Guide

## Deploy to Render (Easiest - Free Tier)

1. Push code to GitHub
2. Go to https://render.com -> New -> Web Service
3. Connect your repo
4. Settings:
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `node server.js`
5. Add Environment Variables:
   - `JWT_SECRET` = (random string)
   - `STRIPE_SECRET_KEY` = (from Stripe dashboard)
   - `STRIPE_WEBHOOK_SECRET` = (from Stripe webhook config)
   - `SITE_URL` = https://your-app.onrender.com
6. Deploy

## Deploy to Railway

```bash
railway login
railway init
railway up
railway env set JWT_SECRET=...
railway env set STRIPE_SECRET_KEY=...
railway env set SITE_URL=https://your-app.up.railway.app
```

## Set up Stripe

1. Create Stripe account at https://stripe.com
2. Get API keys from Dashboard -> Developers
3. Set up webhook endpoint: `https://your-site.com/stripe-webhook`
4. Subscribe to events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`

## Local Development

```bash
cp .env.example .env
npm install
node server.js
# Open http://localhost:3000
```
