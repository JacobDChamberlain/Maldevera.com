import React, { useCallback, useEffect, useState } from 'react';

const CARRIERS = ['USPS', 'UPS', 'FedEx', 'Other'];
const money = n => `$${Number(n).toFixed(2)}`;
const fmtDate = d => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function AddressBlock({ order }) {
    const a = order.shipping_address || {};
    return (
        <address className="mb-0 small">
            {order.shipping_name || order.customer_name}<br />
            {a.line1}<br />
            {a.line2 && <>{a.line2}<br /></>}
            {a.city}, {a.state} {a.postal_code}<br />
            {a.country}
        </address>
    );
}

// One order: who/what/where, plus the ship / undo / test-flag actions.
function AdminOrder({ order, authFetch, onChanged }) {
    const [carrier, setCarrier] = useState(order.carrier || 'USPS');
    const [tracking, setTracking] = useState(order.tracking_number || '');
    const [notify, setNotify] = useState(true);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    const update = async (body) => {
        setBusy(true);
        setErr(null);
        try {
            const res = await authFetch(`/api/admin/orders/${order.id}`, {
                method: 'PUT',
                body: JSON.stringify(body),
            });
            const d = await res.json();
            if (!res.ok) setErr(d.message || 'Failed');
            await onChanged();
        } catch (e) {
            setErr(e.message);
        } finally {
            setBusy(false);
        }
    };

    const markShipped = (e) => {
        e.preventDefault();
        update({ status: 'shipped', carrier, tracking_number: tracking, notify });
    };

    const statusBadge = {
        paid: <span className="badge bg-warning text-dark">To ship</span>,
        shipped: <span className="badge bg-success">Shipped</span>,
        cancelled: <span className="badge bg-secondary">Cancelled</span>,
    }[order.status];

    return (
        <div className={`card mb-3 ${order.is_test ? 'admin-order-test' : ''}`}>
            <div className="card-header d-flex flex-wrap gap-2 align-items-center">
                <strong>#{order.id}</strong>
                <span>{fmtDate(order.placed_at)}</span>
                <span>·</span>
                <span>{order.customer_name || '(no name)'}</span>
                <span className="ms-auto fw-bold">{money(order.total)}</span>
                {statusBadge}
                {order.is_test && <span className="badge bg-info text-dark">Test</span>}
            </div>
            <div className="card-body">
                <div className="row g-3">
                    <div className="col-md-4">
                        <AddressBlock order={order} />
                        <div className="small text-muted mt-2">
                            {order.customer_email && <div><a href={`mailto:${order.customer_email}`}>{order.customer_email}</a></div>}
                            {order.customer_phone && <div>{order.customer_phone}</div>}
                        </div>
                    </div>
                    <div className="col-md-8">
                        <ul className="list-unstyled mb-0">
                            {(order.items || []).map((item, i) => (
                                <li key={i} className="d-flex align-items-center gap-2 mb-1">
                                    {item.image
                                        ? <img src={item.image} alt="" width="40" height="40" style={{ objectFit: 'cover', borderRadius: 3 }} />
                                        : <div className="admin-noimg" style={{ width: 40, height: 40 }} />}
                                    <span>{item.quantity} × {item.name}</span>
                                    <span className="ms-auto text-muted small">{money(item.unit_price)}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                <hr />

                {order.status === 'paid' && (
                    <form onSubmit={markShipped} className="row g-2 align-items-center">
                        <div className="col-auto">
                            <select className="form-select form-select-sm" value={carrier} onChange={e => setCarrier(e.target.value)}>
                                {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>
                        <div className="col">
                            <input
                                className="form-control form-control-sm"
                                placeholder="Tracking number (optional)"
                                value={tracking}
                                onChange={e => setTracking(e.target.value)}
                            />
                        </div>
                        <div className="col-auto form-check ms-2">
                            <input
                                className="form-check-input"
                                type="checkbox"
                                id={`notify-${order.id}`}
                                checked={notify}
                                onChange={e => setNotify(e.target.checked)}
                            />
                            <label className="form-check-label small" htmlFor={`notify-${order.id}`}>Email customer</label>
                        </div>
                        <div className="col-auto">
                            <button className="btn btn-success btn-sm" type="submit" disabled={busy}>
                                {busy ? 'Saving…' : 'Mark shipped'}
                            </button>
                        </div>
                    </form>
                )}

                {order.status === 'shipped' && (
                    <div className="d-flex flex-wrap gap-2 align-items-center small">
                        <span>
                            Shipped{order.shipped_at ? ` ${fmtDate(order.shipped_at)}` : ''}
                            {order.tracking_number && <> · {order.carrier} {order.tracking_number}</>}
                            {order.shipped_email_sent_at
                                ? <> · customer emailed {fmtDate(order.shipped_email_sent_at)}</>
                                : <> · customer not emailed</>}
                        </span>
                        <span className="ms-auto d-flex gap-2">
                            {!order.shipped_email_sent_at && order.customer_email && (
                                <button className="btn btn-outline-primary btn-sm" disabled={busy} onClick={() => update({ notify: true })}>
                                    Send shipped email
                                </button>
                            )}
                            <button
                                className="btn btn-outline-secondary btn-sm"
                                disabled={busy}
                                onClick={() => window.confirm('Move this order back to "To ship"?') && update({ status: 'paid' })}
                            >
                                Undo shipped
                            </button>
                        </span>
                    </div>
                )}

                <div className="d-flex gap-3 mt-2 small">
                    <button className="btn btn-link btn-sm p-0" disabled={busy} onClick={() => update({ is_test: !order.is_test })}>
                        {order.is_test ? 'Not a test order' : 'Mark as test order'}
                    </button>
                    {order.status === 'paid' && (
                        <button
                            className="btn btn-link btn-sm p-0 text-danger"
                            disabled={busy}
                            onClick={() => window.confirm('Mark this order cancelled? (This does not refund it in Stripe.)') && update({ status: 'cancelled' })}
                        >
                            Cancel order
                        </button>
                    )}
                    {order.status === 'cancelled' && (
                        <button className="btn btn-link btn-sm p-0" disabled={busy} onClick={() => update({ status: 'paid' })}>
                            Restore order
                        </button>
                    )}
                </div>

                {err && <div className="alert alert-danger py-1 px-2 mt-2 mb-0 small">{err}</div>}
            </div>
        </div>
    );
}

export default function AdminOrders({ authFetch }) {
    const [orders, setOrders] = useState([]);
    const [includeTest, setIncludeTest] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const load = useCallback(async () => {
        try {
            const res = await authFetch(`/api/admin/orders${includeTest ? '?includeTest=1' : ''}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to load orders');
            setOrders(Array.isArray(data) ? data : []);
            setError(null);
        } catch (e) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    }, [authFetch, includeTest]);

    useEffect(() => { load(); }, [load]);

    const toShip = orders.filter(o => o.status === 'paid');
    const rest = orders.filter(o => o.status !== 'paid');

    return (
        <div>
            <div className="d-flex justify-content-between align-items-center mb-3">
                <span className="text-muted">
                    {toShip.length} to ship · {orders.length} total
                </span>
                <div className="form-check form-switch m-0">
                    <input
                        className="form-check-input"
                        type="checkbox"
                        role="switch"
                        id="include-test-orders"
                        checked={includeTest}
                        onChange={e => setIncludeTest(e.target.checked)}
                    />
                    <label className="form-check-label" htmlFor="include-test-orders">Show test orders</label>
                </div>
            </div>

            {error && <div className="alert alert-danger">{error}</div>}

            {loading ? (
                <div>Loading…</div>
            ) : orders.length === 0 ? (
                <div className="text-muted">No orders yet.</div>
            ) : (
                <>
                    {toShip.length > 0 && <h5 className="mb-3">To ship</h5>}
                    {toShip.map(o => <AdminOrder key={o.id} order={o} authFetch={authFetch} onChanged={load} />)}
                    {rest.length > 0 && <h5 className="mb-3 mt-4">Shipped &amp; past</h5>}
                    {rest.map(o => <AdminOrder key={o.id} order={o} authFetch={authFetch} onChanged={load} />)}
                </>
            )}
        </div>
    );
}
