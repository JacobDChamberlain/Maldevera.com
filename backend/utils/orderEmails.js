// Order emails, sent through Resend. Built from an `orders` row so they read
// the same whether the order just came in or is being marked shipped later.

const FROM = 'Maldevera Merch Store <orders@maldevera.com>';
const BAND_INBOX = 'MaldeveraTX@gmail.com';
const REPLY_TO = ['MaldeveraTX@gmail.com', 'maldeveraorders@gmail.com'];

async function sendEmail({ from, to, subject, html, reply_to }) {
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to, subject, html, reply_to }),
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(`Resend API error: ${JSON.stringify(error)}`);
    }

    return response.json();
}

// Names and addresses are typed by the customer — never trust them as HTML.
function esc(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const money = n => `$${Number(n).toFixed(2)}`;

function addressHtml(order) {
    const a = order.shipping_address || {};
    return `${esc(a.line1)}<br/>${a.line2 ? `${esc(a.line2)}<br/>` : ''}${esc(a.city)}, ${esc(a.state)} ${esc(a.postal_code)}<br/>${esc(a.country)}`;
}

function itemsTableHtml(order) {
    const rows = (order.items || []).map(item => `
        <tr>
            <td style='padding: 10px;'>${esc(item.name)}</td>
            <td style='padding: 10px;'><img src='${esc(item.image || 'https://via.placeholder.com/100')}' alt='${esc(item.name)}' width='100' /></td>
            <td style='padding: 10px;'>${money(item.unit_price)}</td>
            <td style='padding: 10px;'>${esc(item.quantity)}</td>
        </tr>
    `).join('');

    return `
        <table style='width: 100%; border-collapse: collapse;'>
            <thead>
                <tr style='background-color: #f4f4f4;'>
                    <th style='padding: 10px; border: 1px solid #ddd;'>Name</th>
                    <th style='padding: 10px; border: 1px solid #ddd;'>Picture</th>
                    <th style='padding: 10px; border: 1px solid #ddd;'>Price</th>
                    <th style='padding: 10px; border: 1px solid #ddd;'>Quantity</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
            </tbody>
            <tfoot>
                <tr>
                    <td colspan="3" style='padding: 10px; text-align: right; font-weight: bold;'>Total Price:</td>
                    <td style='padding: 10px; font-weight: bold;'>${money(order.total)}</td>
                </tr>
            </tfoot>
        </table>
    `;
}

function trackingUrl(carrier, number) {
    if (!number) return null;
    const n = encodeURIComponent(number.trim());
    switch ((carrier || '').toLowerCase()) {
        case 'usps': return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
        case 'ups': return `https://www.ups.com/track?tracknum=${n}`;
        case 'fedex': return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
        default: return null;
    }
}

const footer = `
    <footer style='margin-top: 20px; font-size: 0.9em; color: #666;'>
        <p>Maldevera Merch Store<br/>Dallas/New Orleans</p>
    </footer>
`;

async function sendOrderConfirmation(order) {
    const html = `
        <div style='font-family: Arial, sans-serif; line-height: 1.5; color: #333;'>
            <h1 style='background-color: #007bff; color: white; padding: 10px;'>Thank You for Your Order!</h1>
            <p>Hi ${esc(order.customer_name)},</p>
            <p>Thank you for shopping with Maldevera! Here are the details of your order:</p>

            <h2>Shipping Address:</h2>
            <p>${addressHtml(order)}</p>

            <h2>Order Details:</h2>
            ${itemsTableHtml(order)}

            <p style='margin-top: 20px;'>We will process and ship your order soon. If you have any questions, feel free to contact us at <a href='mailto:MaldeveraTX@gmail.com'>MaldeveraTX@gmail.com</a>.</p>

            <p>Thank you for supporting Maldevera!</p>
            <p><strong>Total Price:</strong> ${money(order.total)}</p>
            ${footer}
        </div>
    `;

    await sendEmail({
        from: FROM,
        to: order.customer_email,
        subject: 'Order Confirmation - Maldevera Merch Store',
        html,
        reply_to: REPLY_TO,
    });
}

async function sendNewOrderNotification(order) {
    const html = `
        <h1>New Purchase Notification${order.is_test ? ' (test order)' : ''}</h1>
        <h2>Customer Info:</h2>
        <ul>
            <li><strong>Name:</strong> ${esc(order.customer_name)}</li>
            <li><strong>Email:</strong> ${esc(order.customer_email)}</li>
            <li><strong>Phone:</strong> ${esc(order.customer_phone || 'N/A')}</li>
        </ul>
        <h2>Shipping Address:</h2>
        <p>${order.shipping_name ? `${esc(order.shipping_name)}<br/>` : ''}${addressHtml(order)}</p>
        <h2>Purchased Items:</h2>
        ${itemsTableHtml(order)}
        <p>Mark it shipped at <a href='https://maldevera.com/manage'>maldevera.com/manage</a> → Orders.</p>
    `;

    await sendEmail({
        from: FROM,
        to: BAND_INBOX,
        subject: 'New Merch Purchase - Order Details',
        html,
        reply_to: order.customer_email, // Reply goes to the customer
    });
}

async function sendShippedEmail(order) {
    const url = trackingUrl(order.carrier, order.tracking_number);
    const tracking = order.tracking_number
        ? `<p><strong>Tracking${order.carrier ? ` (${esc(order.carrier)})` : ''}:</strong> ${url ? `<a href='${esc(url)}'>${esc(order.tracking_number)}</a>` : esc(order.tracking_number)}</p>`
        : '';

    const html = `
        <div style='font-family: Arial, sans-serif; line-height: 1.5; color: #333;'>
            <h1 style='background-color: #007bff; color: white; padding: 10px;'>Your Order Has Shipped!</h1>
            <p>Hi ${esc(order.customer_name)},</p>
            <p>Your Maldevera order is on its way to:</p>
            <p>${addressHtml(order)}</p>
            ${tracking}

            <h2>What's in the box:</h2>
            ${itemsTableHtml(order)}

            <p style='margin-top: 20px;'>Questions? Just reply to this email or write us at <a href='mailto:MaldeveraTX@gmail.com'>MaldeveraTX@gmail.com</a>.</p>
            <p>Thank you for supporting Maldevera!</p>
            ${footer}
        </div>
    `;

    await sendEmail({
        from: FROM,
        to: order.customer_email,
        subject: 'Your Maldevera Order Has Shipped',
        html,
        reply_to: REPLY_TO,
    });
}

module.exports = { sendOrderConfirmation, sendNewOrderNotification, sendShippedEmail };
