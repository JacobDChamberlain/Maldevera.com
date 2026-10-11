// Turns a completed Stripe Checkout session into the fields of an `orders`
// row. Shared by the webhook (live orders) and the Stripe backfill script.

// Comma-separated emails whose purchases are the band testing the store.
function isTestEmail(email) {
    const list = (process.env.TEST_ORDER_EMAILS || '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean);
    return !!email && list.includes(email.trim().toLowerCase());
}

// Where Stripe puts the shipping address depends on the API version the event
// was rendered with: collected_information (2025-03-31+), shipping_details
// (older), and customer_details.address as a last resort (that's billing).
function shippingFrom(session) {
    const shipping =
        (session.collected_information && session.collected_information.shipping_details) ||
        session.shipping_details ||
        null;
    const details = session.customer_details || {};
    const a = (shipping && shipping.address) || details.address || {};
    return {
        shipping_name: (shipping && shipping.name) || details.name || null,
        shipping_address: {
            line1: a.line1 || null,
            line2: a.line2 || null,
            city: a.city || null,
            state: a.state || null,
            postal_code: a.postal_code || null,
            country: a.country || null,
        },
    };
}

// The [{ id, name, price (cents), quantity }] checkout.js stores in metadata.
function purchasedItemsFrom(session) {
    try {
        const parsed = JSON.parse((session.metadata && session.metadata.purchasedItems) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

// `items` is the snapshot to store; pass lookups (variant id -> image URL) to
// fill in pictures. Everything else comes from the session itself.
function orderFromSession(session, { images = {}, source = 'webhook' } = {}) {
    const details = session.customer_details || {};
    const items = purchasedItemsFrom(session).map(({ id, name, price, quantity }) => ({
        variant_id: id,
        name,
        image: images[id] || null,
        unit_price: Number(price) / 100,
        quantity,
    }));

    return {
        stripe_session_id: session.id,
        stripe_payment_intent_id:
            typeof session.payment_intent === 'string'
                ? session.payment_intent
                : (session.payment_intent && session.payment_intent.id) || null,
        customer_name: details.name || null,
        customer_email: details.email || null,
        customer_phone: details.phone || null,
        ...shippingFrom(session),
        items,
        total: (session.amount_total || 0) / 100,
        is_test: !session.livemode || isTestEmail(details.email),
        source,
        placed_at: new Date(session.created * 1000),
    };
}

module.exports = { orderFromSession, purchasedItemsFrom, isTestEmail };
