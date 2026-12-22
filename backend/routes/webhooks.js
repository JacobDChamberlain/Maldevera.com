const express = require('express');
const { sequelize, Variant, Product, Order } = require('../models');
const { orderFromSession, purchasedItemsFrom } = require('../utils/orderFromSession');
const { sendOrderConfirmation, sendNewOrderNotification } = require('../utils/orderEmails');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const router = express.Router();

// Records the order and decrements stock, once per session. Returns the new
// order, or null if this session was already recorded (Stripe redelivers
// webhooks, and a redelivery must not take stock twice or re-send emails).
async function recordOrder(session) {
    const purchased = purchasedItemsFrom(session);
    const variants = await Variant.findAll({
        where: { id: purchased.map(p => p.id) },
        include: [{ model: Product, as: 'product' }],
    });
    const images = {};
    for (const v of variants) {
        images[v.id] = (v.product && v.product.images && v.product.images[0]) || null;
    }

    return sequelize.transaction(async (t) => {
        const [order, created] = await Order.findOrCreate({
            where: { stripe_session_id: session.id },
            defaults: orderFromSession(session, { images }),
            transaction: t,
        });
        if (!created) return null;

        for (const { id, quantity } of purchased) {
            const variant = await Variant.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
            if (!variant) {
                // Deleted between checkout and payment — still record the sale.
                console.warn(`Order ${order.id}: variant ${id} no longer exists; stock not adjusted`);
                continue;
            }
            variant.stock -= quantity;
            await variant.save({ transaction: t });
        }
        return order;
    });
}

router.post('/', async (req, res) => {
    const sig = req.headers['stripe-signature'];
    let event;

    // Verify webhook signature
    try {
        event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
        console.error('Webhook signature verification failed:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    if (event.type !== 'checkout.session.completed') {
        return res.json({ received: true });
    }

    const session = event.data.object;
    let order;
    try {
        order = await recordOrder(session);
    } catch (error) {
        // Nothing was saved, so let Stripe retry — the unique session id makes
        // the retry safe.
        console.error(`Failed to record order for session ${session.id}:`, error);
        return res.status(500).json({ received: false });
    }

    if (!order) {
        console.log(`Session ${session.id} already recorded; ignoring redelivery.`);
        return res.json({ received: true });
    }

    console.log(`Recorded order ${order.id} and updated stock.`);

    // The order is saved either way; a failed email is logged, not retried.
    try {
        await sendOrderConfirmation(order);
        console.log(`Email successfully sent to customer: ${order.customer_email}`);

        // Wait 1 second to avoid Resend rate limit (2 requests/second)
        await new Promise(resolve => setTimeout(resolve, 1000));

        await sendNewOrderNotification(order);
        console.log('Email successfully sent to MaldeveraTX@gmail.com');
    } catch (error) {
        console.error(`Order ${order.id} saved, but sending emails failed:`, error);
    }

    return res.json({ received: true });
});

module.exports = router;
