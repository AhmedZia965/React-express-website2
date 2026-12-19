import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import {
    getPendingPayments,
    getPayments,
    verifyPayment,
    rejectPayment
} from '../../Services/AdminApi/adminService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Payments.css';

const rejectionSchema = z.object({
    reason: z.string()
        .trim()
        .min(5, 'Please provide a rejection reason.')
        .max(500, 'Reason cannot exceed 500 characters.')
});

const HISTORY_STATUSES = ['All', 'Pending', 'Verified', 'Rejected', 'Voided'];

// Monotonic id so a slower earlier history response cannot overwrite a newer one.
let latestHistoryRequestId = 0;

function formatDate(date) {
    if (!date) {
        return 'Not available';
    }

    return new Date(date).toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

function formatCurrency(amount) {
    return `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;
}

function idOf(value) {
    if (value && typeof value === 'object') {
        return value._id || value.id || '';
    }

    return value || '';
}

function shortId(id) {
    const text = String(id || '');

    return text.length > 12 ? `${text.slice(0, 8)}…` : text;
}

function getEntryId(payment) {
    return (
        idOf(payment.entry) ||
        payment.entryId ||
        idOf(payment.invoice?.entry) ||
        payment.invoice?.entryId ||
        ''
    );
}

function getEntryStatus(payment) {
    return (
        payment.entryStatus ||
        payment.entry?.status ||
        payment.invoice?.entryStatus ||
        payment.invoice?.entry?.status ||
        ''
    );
}

function getEventTitle(payment) {
    return payment.event?.title || payment.invoice?.eventTitle || 'Unknown Event';
}

function getEventCode(payment) {
    return payment.event?.code || payment.invoice?.eventCode || '';
}

function isEventCancelled(payment) {
    return Boolean(
        payment.event?.isCancelled ||
        payment.cancellationContext?.eventCancelled
    );
}

function getCancellationLabel(payment, includeEventCancelled = true) {
    const context = payment.cancellationContext || {};

    if (context.verifiedBeforeCancellation) {
        return 'Verified before cancellation';
    }

    if (context.pendingAtCancellation) {
        return payment.status === 'Voided'
            ? 'Pending at cancellation — voided'
            : 'Pending at cancellation';
    }

    if (includeEventCancelled && isEventCancelled(payment)) {
        const cancelledAt =
            payment.event?.cancelledAt || context.cancelledAt;

        return cancelledAt
            ? `Event cancelled (${formatDate(cancelledAt)})`
            : 'Event cancelled';
    }

    return '';
}

function getStatusClass(status) {
    switch (status) {
        case 'Verified':
            return 'payments-status-verified';
        case 'Pending':
            return 'payments-status-pending';
        case 'Rejected':
            return 'payments-status-rejected';
        case 'Voided':
            return 'payments-status-voided';
        default:
            return 'payments-status-default';
    }
}

function isReplayResponse(response) {
    return Boolean(
        response?.idempotentReplay ||
        response?.payment?.idempotentReplay
    );
}

function Payments() {
    const [payments, setPayments] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [processingId, setProcessingId] = useState(null);
    const [rejectingPayment, setRejectingPayment] = useState(null);

    const [historyPayments, setHistoryPayments] = useState([]);
    const [historyStatus, setHistoryStatus] = useState('All');
    const [historySearch, setHistorySearch] = useState('');
    const [isHistoryLoading, setIsHistoryLoading] = useState(true);
    const [historyError, setHistoryError] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isSubmitting }
    } = useForm({
        resolver: zodResolver(rejectionSchema),
        defaultValues: {
            reason: ''
        }
    });

    const fetchPayments = async () => {
        try {
            setIsLoading(true);
            setError('');

            const response = await getPendingPayments();

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to load pending payments.'
                );
            }

            setPayments(response.payments || []);

            return true;
        } catch (error) {
            setError(
                error.response?.data?.message ||
                error.message ||
                'Failed to load pending payments.'
            );

            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const fetchPaymentHistory = async (
        status = historyStatus,
        search = historySearch
    ) => {
        const requestId = ++latestHistoryRequestId;

        try {
            setIsHistoryLoading(true);
            setHistoryError('');

            const response = await getPayments({
                status,
                q: search.trim()
            });

            if (requestId !== latestHistoryRequestId) {
                return false;
            }

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to load payment history.'
                );
            }

            setHistoryPayments(response.payments || []);

            return true;
        } catch (error) {
            if (requestId === latestHistoryRequestId) {
                setHistoryError(
                    error.response?.data?.message ||
                    error.message ||
                    'Failed to load payment history.'
                );
            }

            return false;
        } finally {
            if (requestId === latestHistoryRequestId) {
                setIsHistoryLoading(false);
            }
        }
    };

    const refreshPayments = async () => {
        await fetchPayments();
        await fetchPaymentHistory();
    };

    useEffect(() => {
        fetchPayments();
    }, []);

    // Load history on mount, then whenever the status filter changes or the
    // search text settles (debounced so typing does not flood the API).
    useEffect(() => {
        const timer = setTimeout(
            () => {
                fetchPaymentHistory(historyStatus, historySearch);
            },
            historySearch ? 350 : 0
        );

        return () => clearTimeout(timer);
    }, [historyStatus, historySearch]);

    const handleVerifyPayment = async (payment) => {
        const confirmed = window.confirm(
            `Are you sure you want to verify this payment of PKR ${payment.amount}?`
        );

        if (!confirmed) {
            return;
        }

        try {
            setProcessingId(payment._id);
            setError('');
            setMessage('');

            const response = await verifyPayment(payment._id);

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to verify payment.'
                );
            }

            await refreshPayments();

            setMessage(
                isReplayResponse(response)
                    ? 'This payment was already verified, so no duplicate change was made.'
                    : response.message || 'Payment verified successfully.'
            );
        } catch (error) {
            const errorMessage =
                error.response?.data?.message ||
                error.message ||
                'Failed to verify payment.';

            // Refresh both lists so a stale queue (e.g. an opposite
            // decision already recorded) is replaced with current state.
            await refreshPayments();
            setError(errorMessage);
        } finally {
            setProcessingId(null);
        }
    };

    const handleRejectPayment = async (data) => {
        if (!rejectingPayment) {
            return;
        }

        try {
            setProcessingId(rejectingPayment._id);
            setError('');
            setMessage('');

            const response = await rejectPayment(
                rejectingPayment._id,
                data.reason.trim()
            );

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to reject payment.'
                );
            }

            setRejectingPayment(null);
            reset({ reason: '' });

            await refreshPayments();

            setMessage(
                isReplayResponse(response)
                    ? 'This payment was already rejected, so no duplicate change was made.'
                    : response.message || 'Payment rejected successfully.'
            );
        } catch (error) {
            const errorMessage =
                error.response?.data?.message ||
                error.message ||
                'Failed to reject payment.';

            if (error.response?.status === 409) {
                // A decision has already been recorded for this payment.
                setRejectingPayment(null);
                reset({ reason: '' });
            }

            await refreshPayments();
            setError(errorMessage);
        } finally {
            setProcessingId(null);
        }
    };

    const renderEntryCell = (payment) => {
        const entryId = getEntryId(payment);
        const entryStatus = getEntryStatus(payment);

        return (
            <div className="payments-entry">
                <strong>
                    {payment.entry?.entryType ||
                        payment.invoice?.entryType ||
                        'Entry'}
                </strong>

                <span>
                    {payment.entry?.teamName ||
                        payment.invoice?.teamName ||
                        'Individual'}
                </span>

                {entryStatus && (
                    <span>Entry status: {entryStatus}</span>
                )}

                {entryId && (
                    <span
                        className="payments-entry-id"
                        title={String(entryId)}
                    >
                        Entry ID: {shortId(entryId)}
                    </span>
                )}
            </div>
        );
    };

    const renderEventCell = (payment) => (
        <div className="payments-event">
            <strong>
                {getEventTitle(payment)}
            </strong>

            <span>
                {getEventCode(payment)}
            </span>

            {isEventCancelled(payment) && (
                <span className="payments-context-label">
                    Event cancelled
                    {payment.event?.cancelledAt ||
                    payment.cancellationContext?.cancelledAt
                        ? ` (${formatDate(
                            payment.event?.cancelledAt ||
                            payment.cancellationContext?.cancelledAt
                        )})`
                        : ''}
                </span>
            )}
        </div>
    );

    const renderParticipantCell = (payment) => (
        <div className="payments-participant">
            <strong>
                {payment.participant?.name || 'Unknown'}
            </strong>

            <span>
                {payment.participant?.email || 'Not available'}
            </span>
        </div>
    );

    return (
        <>
            <Navbar />

            <main className="admin-dashboard">

                <section className="admin-welcome">
                    <div className="admin-welcome-content">
                        <span className="admin-label">
                            ADMINISTRATOR PORTAL
                        </span>

                        <h1>Payment Review</h1>

                        <p>
                            Review participant payment submissions,
                            verify valid payments, and reject submissions
                            with an appropriate reason.
                        </p>
                    </div>

                    <div className="admin-welcome-actions">
                        <div className="admin-welcome-icon">💳</div>

                        <Link
                            to="/admin"
                            className="payments-back-button"
                        >
                            Back to Dashboard
                        </Link>
                    </div>
                </section>

                <section className="payments-content">

                    <div className="admin-section-heading">
                        <span>FINANCIAL MANAGEMENT</span>
                        <h2>Pending Payment Submissions</h2>
                        <p>
                            Only pending submissions require review.
                            Verified and rejected submissions are no
                            longer displayed here; see Payment History below.
                        </p>
                    </div>

                    <div className="payments-summary">
                        <div>
                            <strong>{payments.length}</strong>
                            <span>Pending Payments</span>
                        </div>
                    </div>

                    {message && (
                        <div className="payments-success">
                            {message}
                        </div>
                    )}

                    {error && (
                        <div className="admin-error">
                            {error}
                        </div>
                    )}

                    {isLoading ? (
                        <div className="admin-loading">
                            Loading pending payments...
                        </div>
                    ) : payments.length === 0 ? (
                        <div className="admin-empty">
                            <span>✅</span>
                            <h3>No Pending Payments</h3>
                            <p>
                                There are currently no payment submissions
                                waiting for review.
                            </p>
                        </div>
                    ) : (
                        <div className="admin-events-table-wrapper">
                            <table className="admin-events-table payments-table">
                                <thead>
                                    <tr>
                                        <th>Participant</th>
                                        <th>Event</th>
                                        <th>Entry</th>
                                        <th>Amount</th>
                                        <th>Reference</th>
                                        <th>Submitted</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>

                                <tbody>
                                    {payments.map(payment => {
                                        const cancellationLabel =
                                            getCancellationLabel(payment, false);
                                        const isPending =
                                            !payment.status ||
                                            payment.status === 'Pending';

                                        return (
                                            <tr key={payment._id}>
                                                <td>
                                                    {renderParticipantCell(payment)}
                                                </td>

                                                <td>
                                                    {renderEventCell(payment)}
                                                </td>

                                                <td>
                                                    {renderEntryCell(payment)}
                                                </td>

                                                <td>
                                                    <strong>
                                                        PKR {payment.amount}
                                                    </strong>
                                                </td>

                                                <td>
                                                    <span className="payments-reference">
                                                        {payment.reference}
                                                    </span>

                                                    {cancellationLabel && (
                                                        <span className="payments-context-label">
                                                            {cancellationLabel}
                                                        </span>
                                                    )}
                                                </td>

                                                <td>
                                                    {formatDate(payment.submittedAt)}
                                                </td>

                                                <td>
                                                    {isPending ? (
                                                        <div className="payments-actions">
                                                            <button
                                                                type="button"
                                                                className="payments-verify-button"
                                                                onClick={() => handleVerifyPayment(payment)}
                                                                disabled={processingId !== null || rejectingPayment !== null}
                                                            >
                                                                {processingId === payment._id
                                                                    ? 'Processing...'
                                                                    : 'Verify'}
                                                            </button>

                                                            <button
                                                                type="button"
                                                                className="payments-reject-button"
                                                                onClick={() => {
                                                                    setRejectingPayment(payment);
                                                                    setError('');
                                                                    setMessage('');
                                                                    reset({ reason: '' });
                                                                }}
                                                                disabled={processingId !== null || rejectingPayment !== null}
                                                            >
                                                                Reject
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <span className={`payments-status ${getStatusClass(payment.status)}`}>
                                                            {payment.status}
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <p className="admin-filter-count">
                        Showing {payments.length} pending payment submissions
                    </p>

                    {rejectingPayment && (
                        <div className="payments-rejection-section">

                            <div className="admin-section-heading">
                                <span>PAYMENT REVIEW</span>
                                <h2>Reject Payment</h2>
                                <p>
                                    Reference: {rejectingPayment.reference}
                                </p>
                            </div>

                            <form
                                className="payments-rejection-form"
                                onSubmit={handleSubmit(handleRejectPayment)}
                            >
                                <div className="admin-form-group">
                                    <label htmlFor="rejectionReason">
                                        Rejection Reason
                                    </label>

                                    <textarea
                                        id="rejectionReason"
                                        rows="4"
                                        placeholder="Explain why this payment is being rejected..."
                                        disabled={isSubmitting || processingId !== null}
                                        {...register('reason')}
                                    />

                                    {errors.reason && (
                                        <p className="form-error">
                                            {errors.reason.message}
                                        </p>
                                    )}
                                </div>

                                <div className="payments-actions">
                                    <button
                                        type="submit"
                                        className="payments-reject-button"
                                        disabled={isSubmitting || processingId !== null}
                                    >
                                        {isSubmitting
                                            ? 'Rejecting...'
                                            : 'Confirm Rejection'}
                                    </button>

                                    <button
                                        type="button"
                                        className="payments-cancel-button"
                                        onClick={() => {
                                            setRejectingPayment(null);
                                            reset({ reason: '' });
                                        }}
                                        disabled={isSubmitting || processingId !== null}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </form>
                        </div>
                    )}

                    <div className="payments-history-section">

                        <div className="admin-section-heading">
                            <span>FINANCIAL MANAGEMENT</span>
                            <h2>Payment History</h2>
                            <p>
                                All payment submissions, including verified,
                                rejected and voided payments. This history is
                                read-only; decisions are made from the pending
                                queue above.
                            </p>
                        </div>

                        <div className="payments-history-filters">
                            <div className="payments-filter-group">
                                <label htmlFor="paymentHistoryStatus">
                                    Status
                                </label>

                                <select
                                    id="paymentHistoryStatus"
                                    value={historyStatus}
                                    onChange={(event) =>
                                        setHistoryStatus(event.target.value)
                                    }
                                >
                                    {HISTORY_STATUSES.map(status => (
                                        <option key={status} value={status}>
                                            {status}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="payments-filter-group payments-filter-search">
                                <label htmlFor="paymentHistorySearch">
                                    Search
                                </label>

                                <input
                                    id="paymentHistorySearch"
                                    type="search"
                                    placeholder="Search entry, event, reference or participant"
                                    value={historySearch}
                                    onChange={(event) =>
                                        setHistorySearch(event.target.value)
                                    }
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            fetchPaymentHistory();
                                        }
                                    }}
                                />
                            </div>

                            <button
                                type="button"
                                className="payments-verify-button"
                                onClick={() => fetchPaymentHistory()}
                                disabled={isHistoryLoading}
                            >
                                Search
                            </button>

                            <button
                                type="button"
                                className="payments-cancel-button"
                                onClick={() => {
                                    if (
                                        historyStatus === 'All' &&
                                        historySearch === ''
                                    ) {
                                        fetchPaymentHistory('All', '');
                                    } else {
                                        setHistoryStatus('All');
                                        setHistorySearch('');
                                    }
                                }}
                                disabled={isHistoryLoading}
                            >
                                Clear
                            </button>
                        </div>

                        {historyError && (
                            <div className="admin-error">
                                {historyError}
                            </div>
                        )}

                        {isHistoryLoading ? (
                            <div className="admin-loading">
                                Loading payment history...
                            </div>
                        ) : historyPayments.length === 0 ? (
                            <div className="admin-empty">
                                <span>🧾</span>
                                <h3>No Payments Found</h3>
                                <p>
                                    No payment submissions match the selected
                                    status and search.
                                </p>
                            </div>
                        ) : (
                            <div className="admin-events-table-wrapper">
                                <table className="admin-events-table payments-table payments-history-table">
                                    <thead>
                                        <tr>
                                            <th>Participant</th>
                                            <th>Event</th>
                                            <th>Entry</th>
                                            <th>Amount</th>
                                            <th>Reference</th>
                                            <th>Submitted</th>
                                            <th>Status</th>
                                            <th>Reviewed / Reason</th>
                                            <th>Context</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {historyPayments.map(payment => {
                                            const cancellationLabel =
                                                getCancellationLabel(payment);

                                            return (
                                                <tr key={payment._id}>
                                                    <td>
                                                        {renderParticipantCell(payment)}
                                                    </td>

                                                    <td>
                                                        {renderEventCell(payment)}
                                                    </td>

                                                    <td>
                                                        {renderEntryCell(payment)}
                                                    </td>

                                                    <td>
                                                        <strong>
                                                            {formatCurrency(payment.amount)}
                                                        </strong>
                                                    </td>

                                                    <td>
                                                        <span className="payments-reference">
                                                            {payment.reference}
                                                        </span>
                                                    </td>

                                                    <td>
                                                        {formatDate(payment.submittedAt)}
                                                    </td>

                                                    <td>
                                                        <span className={`payments-status ${getStatusClass(payment.status)}`}>
                                                            {payment.status || 'Not available'}
                                                        </span>
                                                    </td>

                                                    <td>
                                                        <div className="payments-review-note">
                                                            <span>
                                                                {formatDate(payment.reviewedAt)}
                                                            </span>

                                                            {payment.rejectionReason && (
                                                                <span>
                                                                    Rejection reason:{' '}
                                                                    {payment.rejectionReason}
                                                                </span>
                                                            )}

                                                            {payment.status === 'Voided' && (
                                                                <span>
                                                                    Void reason:{' '}
                                                                    {payment.voidReason || 'No reason provided.'}
                                                                    {payment.voidedAt
                                                                        ? ` (${formatDate(payment.voidedAt)})`
                                                                        : ''}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>

                                                    <td>
                                                        {cancellationLabel ? (
                                                            <span className="payments-context-label">
                                                                {cancellationLabel}
                                                            </span>
                                                        ) : (
                                                            '—'
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <p className="admin-filter-count">
                            Showing {historyPayments.length} payment
                            {historyPayments.length === 1 ? '' : 's'} in history
                        </p>

                    </div>

                </section>
            </main>

            <Footer />
        </>
    );
}

export default Payments;
