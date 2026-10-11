#!/usr/bin/env node
// Import past purchases from Stripe into the `orders` table.
//
//   node backend/scripts/backfill-orders-from-stripe.js [--dry-run] [--status=paid]
//
// Env:
//   STRIPE_SECRET_KEY   which Stripe account/mode to read. backend/.env has the
//                       test key; pass the live one (sk_live_…) for real orders.
//   DATABASE_URL        optional — Render's External Database URL to write to
//                       prod. Without it, writes to the local DB from .env.
//   TEST_ORDER_EMAILS   optional — comma-separated; matching purchases are
//                       flagged is_test (hidden in the admin by default).
//
// Only reads from Stripe and only INSERTs orders: stock is never touched, and a
// session that's already in the table is skipped, so re-running is safe.
// Imported orders default to status 'shipped' (they're old); --status=paid
// to import them as unshipped instead.

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Client } = require('pg');
const Stripe = require('stripe');
const { orderFromSession } = require('../utils/orderFromSession');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const statusArg = (args.find(a => a.startsWith('--status=')) || '--status=shipped').split('=')[1];
if (!['paid', 'shipped'].includes(statusArg)) {
    console.error('--status must be paid or shipped');
    process.exit(1);
}

function dbClient() {
    if (process.env.DATABASE_URL) {
        // Render's external connections require SSL.
        return new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    }
    return new Client({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USERNAME || undefined,
        password: process.env.DB_PASSWORD || undefined,
        database: process.env.DB_NAME,
    });
}

// Sessions from before checkout stored metadata.purchasedItems: rebuild that
// list from Stripe's line items (no variant id, so no image either).
async function ensurePurchasedItems(stripe, session) {
    if (session.metadata && session.metadata.purchasedItems) return session;
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100 });
    const purchasedItems = lineItems.data.map(li => ({
        id: null,
        name: li.description,
        price: li.price ? li.price.unit_amount : Math.round(li.amount_total / li.quantity),
        quantity: li.quantity,
    }));
    return { ...session, metadata: { ...(session.metadata || {}), purchasedItems: JSON.stringify(purchasedItems) } };
}

async function main() {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error('set STRIPE_SECRET_KEY');
    const stripe = Stripe(key);
    const mode = key.startsWith('sk_live') ? 'LIVE' : 'TEST';

    const db = dbClient();
    await db.connect();
    const target = process.env.DATABASE_URL ? 'DATABASE_URL (remote)' : `local ${process.env.DB_NAME}`;
    console.log(`Stripe: ${mode} mode → ${target}${dryRun ? ' [dry run, nothing written]' : ''}\n`);

    const images = {};
    const { rows } = await db.query(
        'SELECT v.id, p.images[1] AS image FROM variants v JOIN products p ON p.id = v.product_id'
    );
    for (const r of rows) images[r.id] = r.image;

    let inserted = 0, skipped = 0, unpaid = 0;
    for await (const raw of stripe.checkout.sessions.list({ status: 'complete', limit: 100 })) {
        if (raw.payment_status !== 'paid') { unpaid++; continue; }

        const session = await ensurePurchasedItems(stripe, raw);
        const o = orderFromSession(session, { images, source: 'stripe-backfill' });
        const status = statusArg;
        const label = `${o.placed_at.toISOString().slice(0, 10)}  $${o.total.toFixed(2).padStart(7)}  ${o.customer_email || '(no email)'}${o.is_test ? '  [test]' : ''}`;

        if (dryRun) {
            const exists = await db.query('SELECT 1 FROM orders WHERE stripe_session_id = $1', [o.stripe_session_id]);
            console.log(`${exists.rowCount ? 'exists ' : 'new    '} ${label}`);
            exists.rowCount ? skipped++ : inserted++;
            continue;
        }

        const result = await db.query(
            `INSERT INTO orders (
                stripe_session_id, stripe_payment_intent_id, customer_name, customer_email,
                customer_phone, shipping_name, shipping_address, items, total, status,
                is_test, source, placed_at, "createdAt", "updatedAt"
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now(), now())
            ON CONFLICT (stripe_session_id) DO NOTHING
            RETURNING id`,
            [
                o.stripe_session_id, o.stripe_payment_intent_id, o.customer_name, o.customer_email,
                o.customer_phone, o.shipping_name, JSON.stringify(o.shipping_address), JSON.stringify(o.items),
                o.total, status, o.is_test, o.source, o.placed_at,
            ]
        );
        if (result.rowCount) { inserted++; console.log(`added   ${label}`); }
        else { skipped++; console.log(`exists  ${label}`); }
    }

    await db.end();
    console.log(`\n${dryRun ? 'would add' : 'added'} ${inserted}, already there ${skipped}, unpaid sessions ignored ${unpaid}`);
}

main().catch(err => {
    console.error(err.message || err);
    process.exit(1);
});
