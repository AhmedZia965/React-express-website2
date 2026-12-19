import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { getRefunds, recordRefund } from '../../Services/AdminApi/adminService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Payments.css';
import './Refunds.css';

function formatDate(date) {
    if (!date) return 'Not available';
    return new Date(date).toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

const money = (amount) =>
    `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;

function Refunds() {
    const [invoices, setInvoices] = useState([]);
    const [totals, setTotals] = useState(null);
    const [search, setSearch] = useState('');
    const [onlyDue, setOnlyDue] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [forms, setForms] = useState({});
    const [submittingId, setSubmittingId] = useState(null);

    const fetchRefunds = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await getRefunds({
                q: search.trim() || undefined,
                onlyDue: onlyDue ? 'true' : undefined
            });
            setInvoices(data.invoices || []);
            setTotals(data.totals || null);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to retrieve refunds.'
            );
        } finally {
            setLoading(false);
        }
    }, [search, onlyDue]);

    useEffect(() => {
        const timer = setTimeout(fetchRefunds, 300);
        return () => clearTimeout(timer);
    }, [fetchRefunds]);

    const setForm = (invoiceId, patch) =>
        setForms((current) => ({
            ...current,
            [invoiceId]: { ...current[invoiceId], ...patch }
        }));

    const handleRecord = async (invoice) => {
        const form = forms[invoice._id] || {};
        const amount = Number(form.amount);
        const transactionId = String(form.transactionId || '').trim();

        if (!Number.isSafeInteger(amount) || amount <= 0) {
            setError('Refund amount must be a positive whole number.');
            return;
        }
        if (amount > invoice.refundDue) {
            setError(
                `Refund exceeds the outstanding refundable amount of ${money(invoice.refundDue)}.`
            );
            return;
        }
        if (!transactionId || transactionId.length > 100) {
            setError('Transaction ID must contain 1 to 100 characters.');
            return;
        }

        setSubmittingId(invoice._id);
        setError('');
        setMessage('');
        try {
            const data = await recordRefund(invoice._id, {
                amount,
                transactionId,
                ...(form.paymentId ? { paymentId: form.paymentId } : {})
            });
            setMessage(
                data.idempotentReplay
                    ? 'This refund installment was already recorded; no duplicate was created.'
                    : `Refund of ${money(amount)} recorded. Remaining refund: ${money(data.refund?.refundDue)}.`
            );
            setForm(invoice._id, { amount: '', transactionId: '', paymentId: '' });
            await fetchRefunds();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to record refund.'
            );
        } finally {
            setSubmittingId(null);
        }
    };

    return (
        <>
            <Navbar />
            <main className="admin-dashboard">
                <section className="admin-welcome"><div className="admin-welcome-content">
                    <div>
                        <h1>Refunds</h1>
                        <p>
                            Refund entitlements from withdrawals and event
                            cancellations. Record installments with a distinct
                            transaction ID; no installment may exceed the
                            unpaid entitlement.
                        </p>
                    </div>
                    </div>
                    <div className="admin-welcome-actions">
                        <Link to="/admin/payments" className="payments-back-button">
                            Payments
                        </Link>
                    </div>
                </section>
                <section className="payments-content">

                {message && <div className="payments-success">{message}</div>}
                {error && <div className="admin-error">{error}</div>}

                {totals && (
                    <div className="refunds-totals">
                        <span>Entitlement: <strong>{money(totals.refundEntitlement)}</strong></span>
                        <span>Paid: <strong>{money(totals.refundPaid)}</strong></span>
                        <span>Still due: <strong>{money(totals.refundDue)}</strong></span>
                    </div>
                )}

                <div className="payments-history-filters">
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search event, participant, entry, invoice or transaction ID"
                        aria-label="Search refunds"
                    />
                    <label className="refunds-only-due">
                        <input
                            type="checkbox"
                            checked={onlyDue}
                            onChange={(event) => setOnlyDue(event.target.checked)}
                        />
                        Only refund still due
                    </label>
                </div>

                {loading ? (
                    <p>Loading refunds…</p>
                ) : invoices.length === 0 ? (
                    <p>No refund entitlements found.</p>
                ) : (
                    invoices.map((invoice) => {
                        const form = forms[invoice._id] || {};
                        const verifiedPayments = (invoice.payments || [])
                            .filter((payment) => payment.status === 'Verified');
                        return (
                            <section key={invoice._id} className="refunds-card">
                                <div className="refunds-card-header">
                                    <div>
                                        <h2>
                                            {invoice.eventTitle} ({invoice.eventCode})
                                            {invoice.event?.isCancelled && (
                                                <span className="payments-context-label">
                                                    Event cancelled
                                                </span>
                                            )}
                                        </h2>
                                        <p>
                                            {invoice.entryType}
                                            {invoice.teamName ? ` · ${invoice.teamName}` : ''}
                                            {' · '}Entry {String(invoice.entry)}
                                            {' · '}Status {invoice.entryStatus || '—'}
                                        </p>
                                        <p>
                                            Payer: {invoice.paymentAuthorizedUser?.name || '—'}
                                            {invoice.paymentAuthorizedUser?.email
                                                ? ` (${invoice.paymentAuthorizedUser.email})`
                                                : ''}
                                        </p>
                                    </div>
                                    <div className="refunds-amounts">
                                        <span>Verified: {money(invoice.verifiedAmount)}</span>
                                        <span>
                                            Entitlement ({invoice.refundPercentage}%):{' '}
                                            {money(invoice.refundEntitlement)}
                                        </span>
                                        <span>Paid: {money(invoice.refundPaid)}</span>
                                        <strong>Still due: {money(invoice.refundDue)}</strong>
                                    </div>
                                </div>

                                {(invoice.refundInstallments || []).length > 0 && (
                                    <table className="refunds-table">
                                        <thead>
                                            <tr>
                                                <th>Transaction ID</th>
                                                <th>Amount</th>
                                                <th>Reason</th>
                                                <th>Recorded</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {invoice.refundInstallments.map((refund) => (
                                                <tr key={refund._id}>
                                                    <td>{refund.transactionId}</td>
                                                    <td>{money(refund.amount)}</td>
                                                    <td>{refund.reason}</td>
                                                    <td>{formatDate(refund.recordedAt)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}

                                {invoice.refundDue > 0 ? (
                                    <div className="refunds-form">
                                        <label>
                                            Amount (max {money(invoice.refundDue)})
                                            <input
                                                type="number"
                                                min="1"
                                                max={invoice.refundDue}
                                                step="1"
                                                value={form.amount || ''}
                                                onChange={(event) =>
                                                    setForm(invoice._id, {
                                                        amount: event.target.value
                                                    })}
                                            />
                                        </label>
                                        <label>
                                            Transaction ID
                                            <input
                                                type="text"
                                                maxLength="100"
                                                value={form.transactionId || ''}
                                                onChange={(event) =>
                                                    setForm(invoice._id, {
                                                        transactionId: event.target.value
                                                    })}
                                                placeholder="Distinct transaction ID"
                                            />
                                        </label>
                                        {verifiedPayments.length > 0 && (
                                            <label>
                                                Against verified payment (optional)
                                                <select
                                                    value={form.paymentId || ''}
                                                    onChange={(event) =>
                                                        setForm(invoice._id, {
                                                            paymentId: event.target.value
                                                        })}
                                                >
                                                    <option value="">Not allocated</option>
                                                    {verifiedPayments.map((payment) => (
                                                        <option key={payment._id} value={payment._id}>
                                                            {payment.reference} · {money(payment.amount)}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        )}
                                        <button
                                            type="button"
                                            disabled={submittingId === invoice._id}
                                            onClick={() => handleRecord(invoice)}
                                        >
                                            {submittingId === invoice._id
                                                ? 'Recording…'
                                                : 'Record installment'}
                                        </button>
                                    </div>
                                ) : (
                                    <p className="refunds-settled">
                                        Refund fully settled.
                                    </p>
                                )}
                            </section>
                        );
                    })
                )}
                </section>
            </main>
            <Footer />
        </>
    );
}

export default Refunds;
