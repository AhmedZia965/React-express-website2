import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';

import {
    getMyInvoices,
    getInvoiceDetails,
    submitInvoicePayment
} from '../../Services/ParticipantApi/participantService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Invoices.css';

const paymentSchema = z.object({
    amount: z.coerce
        .number()
        .int('Amount must be a whole number.')
        .positive('Amount must be greater than zero.'),
    reference: z.string()
        .trim()
        .min(1, 'Payment reference is required.')
        .max(100, 'Reference cannot exceed 100 characters.')
});

function formatCurrency(amount) {
    return `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;
}

function formatDate(date) {
    if (!date) return 'Not available';

    return new Date(date).toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

// First value that is actually present (false and 0 count as present).
function firstValue(...values) {
    return values.find(
        value => value !== undefined && value !== null && value !== ''
    );
}

function numberValue(...values) {
    const value = firstValue(...values);
    const number = Number(value);

    return value === undefined || !Number.isFinite(number) ? 0 : number;
}

function idOf(value) {
    if (value && typeof value === 'object') {
        return value._id || value.id || '';
    }

    return value || '';
}

// Normalise an invoice (old or new API shape) into one statement view so the
// page keeps working when the additive Section 5 fields are absent.
function getInvoiceView(invoice = {}, statementOverride = null, refunds = []) {
    const statement = statementOverride || invoice.statement || {};

    const charge = numberValue(
        statement.charge,
        invoice.charge,
        statement.amountDue,
        invoice.amountDue
    );
    const amountDue = numberValue(
        statement.amountDue,
        invoice.amountDue,
        charge
    );
    const verifiedAmount = numberValue(
        statement.verifiedAmount,
        invoice.verifiedAmount,
        statement.amountPaid,
        invoice.amountPaid
    );
    const amountPaid = numberValue(
        statement.amountPaid,
        invoice.amountPaid,
        verifiedAmount
    );

    const status = statement.status || invoice.status || 'Unpaid';
    const voidedAt = firstValue(statement.voidedAt, invoice.voidedAt);
    const voidReason = firstValue(statement.voidReason, invoice.voidReason);
    const isVoided = Boolean(
        firstValue(
            statement.isVoided,
            invoice.isVoided,
            status === 'Voided' || Boolean(voidedAt)
        )
    );

    const outstandingRaw = firstValue(
        statement.outstandingBalance,
        invoice.outstandingBalance,
        statement.balanceDue,
        invoice.balanceDue
    );
    const outstandingBalance = outstandingRaw === undefined
        ? (isVoided ? 0 : Math.max(amountDue - verifiedAmount, 0))
        : numberValue(outstandingRaw);
    const balanceDue = numberValue(
        statement.balanceDue,
        invoice.balanceDue,
        outstandingBalance
    );

    const settledRaw = firstValue(statement.isSettled, invoice.isSettled);
    const isSettled = !isVoided && (
        charge === 0 ||
        (settledRaw !== undefined
            ? Boolean(settledRaw)
            : status === 'Paid' ||
                (outstandingBalance <= 0 && verifiedAmount >= charge))
    );

    const refundInstallments = refunds.length > 0
        ? refunds
        : statement.refundInstallments ||
            invoice.refundInstallments ||
            invoice.refunds ||
            [];
    const refundPaidFromList = refundInstallments.reduce(
        (total, refund) => total + numberValue(refund.amount),
        0
    );
    const refundEntitlement = numberValue(
        statement.refundEntitlement,
        invoice.refundEntitlement
    );
    const refundPaid = numberValue(
        statement.refundPaid,
        invoice.refundPaid,
        refundInstallments.length > 0 ? refundPaidFromList : undefined
    );
    const refundDueRaw = firstValue(statement.refundDue, invoice.refundDue);
    const refundDue = refundDueRaw === undefined
        ? Math.max(refundEntitlement - refundPaid, 0)
        : numberValue(refundDueRaw);

    return {
        statement,
        originalFee: numberValue(statement.originalFee, invoice.originalFee),
        discountPercentage: numberValue(
            statement.discountPercentage,
            invoice.discountPercentage
        ),
        discountAmount: numberValue(
            statement.discountAmount,
            invoice.discountAmount
        ),
        charge,
        amountDue,
        verifiedAmount,
        amountPaid,
        outstandingBalance,
        balanceDue,
        status,
        entryStatus: firstValue(statement.entryStatus, invoice.entryStatus),
        isVoided,
        isSettled,
        voidedAt,
        voidReason,
        refundEntitlement,
        refundPaid,
        refundDue,
        refundPercentage: firstValue(
            statement.refundPercentage,
            invoice.refundPercentage
        ),
        refundInstallments
    };
}

// First non-empty array among the shapes the API may use, else an empty list.
function pickArray(...arrays) {
    return arrays.find(array => Array.isArray(array) && array.length > 0) || [];
}

function isWithdrawnOrCancelledStatement(invoice) {
    const view = getInvoiceView(invoice);

    return (
        ['Withdrawn', 'Cancelled', 'Canceled'].includes(view.entryStatus) ||
        (view.isVoided && /withdraw|cancel/i.test(view.voidReason || ''))
    );
}

function isAuthorizedPayer(invoice, currentUserId) {
    if (!invoice) return false;

    if (typeof invoice.isPaymentAuthorized === 'boolean') {
        return invoice.isPaymentAuthorized;
    }

    if (typeof invoice.statement?.isPaymentAuthorized === 'boolean') {
        return invoice.statement.isPaymentAuthorized;
    }

    const authorizedId = idOf(invoice.paymentAuthorizedUser);

    return Boolean(
        authorizedId &&
        currentUserId &&
        String(authorizedId) === String(currentUserId)
    );
}

function getCancellationLabel(payment) {
    const context = payment.cancellationContext || {};

    if (context.verifiedBeforeCancellation) {
        return 'Verified before cancellation';
    }

    if (context.pendingAtCancellation) {
        return payment.status === 'Voided'
            ? 'Pending at cancellation — voided'
            : 'Pending at cancellation';
    }

    if (context.eventCancelled && payment.status === 'Voided') {
        return 'Voided after event cancellation';
    }

    return '';
}

function getPaymentErrorMessage(err) {
    const serverMessage = err.response?.data?.message;

    // Always surface the server's own reason (reference taken, already
    // pending, settled, voided, amount mismatch, ...).
    if (serverMessage) return serverMessage;

    switch (err.response?.data?.code) {
        case 'PAYMENT_REFERENCE_TAKEN':
            return 'This payment reference has already been used. Please use a different reference.';
        case 'PAYMENT_ALREADY_PENDING':
            return 'A payment is already awaiting Admin review.';
        case 'INVOICE_SETTLED':
            return 'This invoice is already settled. No payment is due.';
        case 'INVOICE_VOIDED':
            return 'This invoice has been voided. No payment can be submitted.';
        case 'PAYMENT_AMOUNT_MISMATCH':
            return 'Payment must be for the entire outstanding balance.';
        default:
            return 'Unable to submit payment.';
    }
}

function Invoices() {
    const { user } = useAuth();
    const [searchParams] = useSearchParams();
    const deepLinkInvoiceId = searchParams.get('invoiceId');

    const [invoices, setInvoices] = useState([]);
    const [selectedInvoice, setSelectedInvoice] = useState(null);
    const [selectedStatement, setSelectedStatement] = useState(null);
    const [payments, setPayments] = useState([]);
    const [refunds, setRefunds] = useState([]);

    const [isLoading, setIsLoading] = useState(true);
    const [isDetailsLoading, setIsDetailsLoading] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        setError: setFormError,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(paymentSchema),
        defaultValues: {
            amount: '',
            reference: ''
        }
    });

    const currentUserId = user?._id || user?.id;

    const fetchInvoices = async () => {
        try {
            setError('');

            const response = await getMyInvoices();

            setInvoices(
                Array.isArray(response)
                    ? response
                    : response.invoices || []
            );
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to load your invoices.'
            );
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchInvoices();
    }, []);

    // Deep link from a withdrawal/cancellation result:
    // /participant/invoices?invoiceId=<id> opens that statement.
    useEffect(() => {
        if (deepLinkInvoiceId) {
            handleViewInvoice(deepLinkInvoiceId);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deepLinkInvoiceId]);

    const handleViewInvoice = async (invoiceId) => {
        try {
            setIsDetailsLoading(true);
            setSelectedInvoice(null);
            setSelectedStatement(null);
            setPayments([]);
            setRefunds([]);
            setError('');
            setMessage('');

            const response = await getInvoiceDetails(invoiceId);

            const invoice = response.invoice || response;
            const statement = response.statement || invoice.statement || null;
            const paymentHistory = pickArray(
                response.payments,
                invoice.payments,
                statement?.payments
            );
            const refundHistory = pickArray(
                response.refunds,
                response.refundInstallments,
                invoice.refunds,
                invoice.refundInstallments,
                statement?.refundInstallments
            );

            setSelectedInvoice(invoice);
            setSelectedStatement(statement);
            setPayments(paymentHistory);
            setRefunds(refundHistory);

            const view = getInvoiceView(invoice, statement, refundHistory);

            reset({
                amount: !view.isVoided &&
                    !view.isSettled &&
                    view.outstandingBalance > 0
                    ? String(view.outstandingBalance)
                    : '',
                reference: ''
            });

            return true;
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to load invoice details.'
            );

            return false;
        } finally {
            setIsDetailsLoading(false);
        }
    };

    const handlePaymentSubmit = async (data) => {
        if (!selectedInvoice) return;

        const view = getInvoiceView(
            selectedInvoice,
            selectedStatement,
            refunds
        );

        if (view.isVoided) {
            setError(
                'This invoice has been voided. No payment can be submitted for it.'
            );
            return;
        }

        if (view.isSettled || view.outstandingBalance <= 0) {
            setError(
                'This invoice is settled. No outstanding balance remains.'
            );
            return;
        }

        if (!isAuthorizedPayer(selectedInvoice, currentUserId)) {
            setError('You are not authorized to submit payment for this invoice.');
            return;
        }

        const pendingPayment = payments.some(
            payment => payment.status === 'Pending'
        );

        if (pendingPayment) {
            setError('A payment is already awaiting Admin review.');
            return;
        }

        if (Number(data.amount) !== Number(view.outstandingBalance)) {
            setFormError('amount', {
                type: 'manual',
                message: 'Payment must be for the entire outstanding balance.'
            });
            return;
        }

        try {
            setIsSubmitting(true);
            setError('');
            setMessage('');

            const invoiceId = selectedInvoice._id;

            const response = await submitInvoicePayment(invoiceId, {
                amount: data.amount,
                reference: data.reference.trim()
            });

            const isReplay = Boolean(
                response?.idempotentReplay ||
                response?.payment?.idempotentReplay
            );

            reset({
                amount: '',
                reference: ''
            });

            await fetchInvoices();
            await handleViewInvoice(invoiceId);

            setMessage(
                isReplay
                    ? 'This payment was already submitted, so no duplicate was created. It is awaiting Admin review.'
                    : response?.message ||
                        'Payment submitted successfully. It is awaiting Admin review.'
            );
        } catch (err) {
            setError(getPaymentErrorMessage(err));
        } finally {
            setIsSubmitting(false);
        }
    };

    const getStatusClass = (status) => {
        switch (status) {
            case 'Paid':
            case 'Verified':
            case 'Settled':
            case 'Confirmed':
            case 'Active':
                return 'invoice-status-paid';

            case 'PartiallyPaid':
                return 'invoice-status-partial';

            case 'Pending':
                return 'invoice-status-pending';

            case 'Rejected':
                return 'invoice-status-rejected';

            case 'Voided':
            case 'Withdrawn':
            case 'Cancelled':
            case 'Canceled':
                return 'invoice-status-voided';

            default:
                return 'invoice-status-unpaid';
        }
    };

    const selectedView = selectedInvoice
        ? getInvoiceView(selectedInvoice, selectedStatement, refunds)
        : null;

    const isPaymentAuthorized = isAuthorizedPayer(
        selectedInvoice,
        currentUserId
    );

    const hasPendingPayment = payments.some(
        payment => payment.status === 'Pending'
    );

    const activeInvoices = invoices.filter(
        invoice => !isWithdrawnOrCancelledStatement(invoice)
    );
    const withdrawnInvoices = invoices.filter(
        invoice => isWithdrawnOrCancelledStatement(invoice)
    );

    const renderInvoicesTable = (list, emptyText) => {
        if (list.length === 0) {
            return (
                <div className="invoice-empty-state invoice-section-empty">
                    <p>{emptyText}</p>
                </div>
            );
        }

        return (
            <div className="invoices-table-wrapper">
                <table className="invoices-table">
                    <thead>
                        <tr>
                            <th>Event</th>
                            <th>Entry Type</th>
                            <th>Amount Due</th>
                            <th>Verified Amount</th>
                            <th>Balance</th>
                            <th>Entry Status</th>
                            <th>Refund Due</th>
                            <th>Status</th>
                            <th>Action</th>
                        </tr>
                    </thead>

                    <tbody>
                        {list.map(invoice => {
                            const view = getInvoiceView(invoice);
                            const displayStatus = view.isVoided
                                ? 'Voided'
                                : view.status;

                            return (
                                <tr key={invoice._id}>
                                    <td>
                                        <strong>
                                            {invoice.eventCode}
                                        </strong>

                                        <span>
                                            {invoice.eventTitle}
                                        </span>
                                    </td>

                                    <td>
                                        {invoice.entryType === 'Team'
                                            ? invoice.teamName || 'Team'
                                            : 'Individual'}
                                    </td>

                                    <td>
                                        {formatCurrency(view.amountDue)}
                                    </td>

                                    <td>
                                        {formatCurrency(view.verifiedAmount)}
                                    </td>

                                    <td>
                                        {formatCurrency(view.outstandingBalance)}
                                    </td>

                                    <td>
                                        {view.entryStatus ? (
                                            <span className={`invoice-status ${getStatusClass(view.entryStatus)}`}>
                                                {view.entryStatus}
                                            </span>
                                        ) : (
                                            'Not available'
                                        )}
                                    </td>

                                    <td>
                                        {formatCurrency(view.refundDue)}
                                    </td>

                                    <td>
                                        <span className={`invoice-status ${getStatusClass(displayStatus)}`}>
                                            {displayStatus}
                                        </span>

                                        {view.isSettled && (
                                            <span className="invoice-status-note">
                                                {view.charge === 0
                                                    ? 'Settled · Zero charge'
                                                    : 'Settled'}
                                            </span>
                                        )}
                                    </td>

                                    <td>
                                        <button
                                            type="button"
                                            className="invoice-view-button"
                                            onClick={() => handleViewInvoice(invoice._id)}
                                            disabled={isDetailsLoading}
                                        >
                                            View Details
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        );
    };

    return (
        <>
            <Navbar />

            <main className="invoices-page">

                <section className="invoices-header">
                    <div>
                        <span className="invoices-label">
                            PARTICIPANT PORTAL
                        </span>

                        <h1>My Invoices</h1>

                        <p>
                            Manage registration invoices and submit
                            simulated payments for your festival entries.
                        </p>
                    </div>

                    <Link
                        to="/participant"
                        className="invoices-back-button"
                    >
                        ← Dashboard
                    </Link>
                </section>

                <section className="invoices-summary">

                    <div className="invoice-summary-card">
                        <span>Total Invoices</span>
                        <strong>{invoices.length}</strong>
                    </div>

                    <div className="invoice-summary-card">
                        <span>Unpaid Invoices</span>
                        <strong>
                            {
                                invoices.filter(
                                    invoice => invoice.status === 'Unpaid'
                                ).length
                            }
                        </strong>
                    </div>

                    <div className="invoice-summary-card">
                        <span>Partially Paid</span>
                        <strong>
                            {
                                invoices.filter(
                                    invoice => invoice.status === 'PartiallyPaid'
                                ).length
                            }
                        </strong>
                    </div>

                    <div className="invoice-summary-card">
                        <span>Paid Invoices</span>
                        <strong>
                            {
                                invoices.filter(
                                    invoice => invoice.status === 'Paid'
                                ).length
                            }
                        </strong>
                    </div>

                </section>

                {error && (
                    <div className="invoice-message invoice-error">
                        {error}
                    </div>
                )}

                {message && (
                    <div className="invoice-message invoice-success">
                        {message}
                    </div>
                )}

                <section className="invoices-content">

                    <div className="invoices-section-heading">
                        <h2>Your Registration Invoices</h2>
                        <p>
                            Select an invoice to view its details and payment history.
                        </p>
                    </div>

                    {isLoading ? (
                        <div className="invoice-empty-state">
                            Loading invoices...
                        </div>
                    ) : invoices.length === 0 ? (
                        <div className="invoice-empty-state">
                            <span>📄</span>
                            <h3>No invoices found</h3>
                            <p>
                                Invoices will appear here after your
                                event registrations are confirmed.
                            </p>

                            <Link to="/events">
                                Browse Events →
                            </Link>
                        </div>
                    ) : (
                        <>
                            <div className="invoice-statement-group">
                                <div className="invoices-section-heading invoice-subsection-heading">
                                    <h3>Active Statements</h3>
                                    <p>
                                        Invoices for your current festival entries.
                                    </p>
                                </div>

                                {renderInvoicesTable(
                                    activeInvoices,
                                    'No active statements found.'
                                )}
                            </div>

                            <div className="invoice-statement-group">
                                <div className="invoices-section-heading invoice-subsection-heading">
                                    <h3>Withdrawn / Cancelled-Entry Statements</h3>
                                    <p>
                                        Statements for withdrawn entries or
                                        cancelled events. These remain available
                                        so you can check refunds and payment history.
                                    </p>
                                </div>

                                {renderInvoicesTable(
                                    withdrawnInvoices,
                                    'No withdrawn or cancelled-entry statements found.'
                                )}
                            </div>
                        </>
                    )}

                </section>

                {(selectedInvoice || isDetailsLoading) && (
                    <section className="invoice-details-section">

                        <div className="invoices-section-heading">
                            <h2>Invoice Details</h2>
                            {selectedInvoice && (
                                <p>
                                    Invoice issued on {formatDate(selectedInvoice.issuedAt)}
                                </p>
                            )}
                        </div>

                        {isDetailsLoading ? (
                            <div className="invoice-empty-state">
                                Loading invoice details...
                            </div>
                        ) : selectedInvoice && selectedView && (
                            <>
                                <div className="invoice-details-card">

                                    <div className="invoice-details-header">
                                        <div>
                                            <span>EVENT</span>
                                            <h3>{selectedInvoice.eventTitle}</h3>
                                            <p>
                                                Event Code: {selectedInvoice.eventCode}
                                            </p>
                                        </div>

                                        <span className={`invoice-status ${getStatusClass(selectedView.isVoided ? 'Voided' : selectedView.status)}`}>
                                            {selectedView.isVoided
                                                ? 'Voided'
                                                : selectedView.status}
                                        </span>
                                    </div>

                                    <div className="invoice-details-grid">

                                        <div>
                                            <span>Entry Type</span>
                                            <strong>{selectedInvoice.entryType}</strong>
                                        </div>

                                        {selectedInvoice.teamName && (
                                            <div>
                                                <span>Team Name</span>
                                                <strong>{selectedInvoice.teamName}</strong>
                                            </div>
                                        )}

                                        <div>
                                            <span>Entry Status</span>
                                            <strong>
                                                {selectedView.entryStatus || 'Not available'}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Statement Status</span>
                                            <strong>
                                                {selectedView.isVoided
                                                    ? 'Voided'
                                                    : selectedView.isSettled
                                                        ? selectedView.charge === 0
                                                            ? 'Settled (Zero Charge)'
                                                            : 'Settled'
                                                        : selectedView.status}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Original Fee</span>
                                            <strong>
                                                {formatCurrency(selectedView.originalFee)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Discount</span>
                                            <strong>
                                                {selectedView.discountPercentage}%
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Discount Amount</span>
                                            <strong>
                                                {formatCurrency(selectedView.discountAmount)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Final Charge / Amount Due</span>
                                            <strong>
                                                {formatCurrency(selectedView.charge)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Verified Amount</span>
                                            <strong>
                                                {formatCurrency(selectedView.verifiedAmount)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Outstanding Balance</span>
                                            <strong className="invoice-balance">
                                                {formatCurrency(selectedView.outstandingBalance)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Refund Entitlement</span>
                                            <strong>
                                                {formatCurrency(selectedView.refundEntitlement)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Refund Percentage</span>
                                            <strong>
                                                {selectedView.refundPercentage === undefined
                                                    ? 'Not available'
                                                    : `${selectedView.refundPercentage}%`}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Refund Installments Paid</span>
                                            <strong>
                                                {formatCurrency(selectedView.refundPaid)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Refund Still Due</span>
                                            <strong>
                                                {formatCurrency(selectedView.refundDue)}
                                            </strong>
                                        </div>

                                        {selectedView.isVoided && (
                                            <>
                                                <div>
                                                    <span>Voided At</span>
                                                    <strong>
                                                        {formatDate(selectedView.voidedAt)}
                                                    </strong>
                                                </div>

                                                <div>
                                                    <span>Void Reason</span>
                                                    <strong>
                                                        {selectedView.voidReason || 'No reason provided.'}
                                                    </strong>
                                                </div>
                                            </>
                                        )}

                                    </div>

                                    {selectedView.isVoided ? (
                                        <p className="invoice-statement-note invoice-statement-note-voided">
                                            This statement has been voided
                                            {selectedView.voidReason
                                                ? `: ${selectedView.voidReason}`
                                                : ''}
                                            . No further payment is due on it;
                                            any refund still due is shown above.
                                        </p>
                                    ) : selectedView.isSettled && (
                                        <p className="invoice-statement-note">
                                            {selectedView.charge === 0
                                                ? 'This invoice is settled with a zero charge. No payment is due.'
                                                : 'This invoice is settled. No outstanding balance remains.'}
                                        </p>
                                    )}
                                </div>

                                <div className="invoice-payment-card">

                                    <h3>Submit Payment</h3>

                                    {selectedView.isVoided ? (
                                        <p className="invoice-payment-state">
                                            This invoice has been voided
                                            {selectedView.voidReason
                                                ? ` (${selectedView.voidReason})`
                                                : ''}
                                            , so no payment can be submitted for it.
                                        </p>
                                    ) : selectedView.isSettled ||
                                        selectedView.outstandingBalance <= 0 ? (
                                        <p className="invoice-payment-state">
                                            {selectedView.charge === 0
                                                ? 'This invoice is settled with a zero charge. No payment is due.'
                                                : 'This invoice is settled. No outstanding balance remains, so no payment can be submitted.'}
                                        </p>
                                    ) : !isPaymentAuthorized ? (
                                        <p>
                                            Only the original team captain or
                                            authorized participant can submit
                                            payment for this invoice.
                                        </p>
                                    ) : hasPendingPayment ? (
                                        <p>
                                            Your payment submission is awaiting
                                            Admin review. You can submit another
                                            payment after it has been reviewed.
                                        </p>
                                    ) : (
                                        <>
                                            <p>
                                                Submit your simulated payment
                                                for Admin verification.
                                            </p>

                                            <form
                                                onSubmit={handleSubmit(handlePaymentSubmit)}
                                                className="invoice-payment-form"
                                            >

                                                <div className="invoice-form-group">
                                                    <label htmlFor="amount">
                                                        Payment Amount (PKR)
                                                    </label>

                                                    <input
                                                        id="amount"
                                                        type="number"
                                                        min="1"
                                                        max={selectedView.outstandingBalance}
                                                        step="1"
                                                        placeholder="Enter payment amount"
                                                        disabled={isSubmitting}
                                                        {...register('amount', {
                                                            valueAsNumber: true
                                                        })}
                                                    />

                                                    {errors.amount && (
                                                        <span className="invoice-field-error">
                                                            {errors.amount.message}
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="invoice-form-group">
                                                    <label htmlFor="reference">
                                                        Payment Reference
                                                    </label>

                                                    <input
                                                        id="reference"
                                                        type="text"
                                                        maxLength="100"
                                                        placeholder="Enter a unique payment reference"
                                                        disabled={isSubmitting}
                                                        {...register('reference')}
                                                    />

                                                    {errors.reference && (
                                                        <span className="invoice-field-error">
                                                            {errors.reference.message}
                                                        </span>
                                                    )}
                                                </div>

                                                <button
                                                    type="submit"
                                                    className="invoice-submit-button"
                                                    disabled={isSubmitting}
                                                >
                                                    {isSubmitting
                                                        ? 'Submitting...'
                                                        : 'Submit Payment'}
                                                </button>

                                            </form>
                                        </>
                                    )}
                                </div>

                                <div className="invoice-history-card">

                                    <h3>Payment History</h3>

                                    {payments.length === 0 ? (
                                        <p className="invoice-history-empty">
                                            No payment submissions found.
                                        </p>
                                    ) : (
                                        <div className="invoice-history-table-wrapper">
                                            <table className="invoice-history-table">
                                                <thead>
                                                    <tr>
                                                        <th>Reference</th>
                                                        <th>Amount</th>
                                                        <th>Submitted</th>
                                                        <th>Status</th>
                                                        <th>Review Date</th>
                                                        <th>Notes</th>
                                                    </tr>
                                                </thead>

                                                <tbody>
                                                    {payments.map(payment => {
                                                        const cancellationLabel =
                                                            getCancellationLabel(payment);

                                                        return (
                                                            <tr key={payment._id}>
                                                                <td>{payment.reference}</td>

                                                                <td>
                                                                    {formatCurrency(payment.amount)}
                                                                </td>

                                                                <td>
                                                                    {formatDate(payment.submittedAt)}
                                                                </td>

                                                                <td>
                                                                    <span className={`invoice-status ${getStatusClass(payment.status)}`}>
                                                                        {payment.status}
                                                                    </span>
                                                                </td>

                                                                <td>
                                                                    {formatDate(payment.reviewedAt)}
                                                                </td>

                                                                <td className="invoice-history-notes">
                                                                    {cancellationLabel && (
                                                                        <span className="invoice-context-label">
                                                                            {cancellationLabel}
                                                                        </span>
                                                                    )}

                                                                    {payment.status === 'Rejected' && (
                                                                        <span>
                                                                            Rejection reason:{' '}
                                                                            {payment.rejectionReason || 'No reason provided.'}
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

                                                                    {!cancellationLabel &&
                                                                        payment.status !== 'Rejected' &&
                                                                        payment.status !== 'Voided' &&
                                                                        '—'}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}

                                    {payments.some(payment => payment.status === 'Rejected') && (
                                        <div className="invoice-rejection-list">
                                            <h4>Rejected Payment Reasons</h4>

                                            {payments
                                                .filter(payment => payment.status === 'Rejected')
                                                .map(payment => (
                                                    <div key={payment._id}>
                                                        <strong>{payment.reference}</strong>
                                                        <p>
                                                            {payment.rejectionReason || 'No reason provided.'}
                                                        </p>
                                                    </div>
                                                ))}
                                        </div>
                                    )}

                                </div>

                                <div className="invoice-history-card invoice-refund-card">

                                    <h3>Refund Installments</h3>

                                    <p className="invoice-refund-summary">
                                        Refund entitlement:{' '}
                                        {formatCurrency(selectedView.refundEntitlement)}
                                        {' · '}Paid in installments:{' '}
                                        {formatCurrency(selectedView.refundPaid)}
                                        {' · '}Refund still due:{' '}
                                        {formatCurrency(selectedView.refundDue)}
                                    </p>

                                    {refunds.length === 0 ? (
                                        <p className="invoice-history-empty">
                                            No refund installments have been recorded yet.
                                        </p>
                                    ) : (
                                        <div className="invoice-history-table-wrapper">
                                            <table className="invoice-history-table">
                                                <thead>
                                                    <tr>
                                                        <th>Transaction ID</th>
                                                        <th>Amount</th>
                                                        <th>Reason</th>
                                                        <th>Recorded</th>
                                                    </tr>
                                                </thead>

                                                <tbody>
                                                    {refunds.map((refund, index) => (
                                                        <tr key={refund._id || refund.transactionId || index}>
                                                            <td>
                                                                {refund.transactionId || 'Not available'}
                                                            </td>

                                                            <td>
                                                                {formatCurrency(refund.amount)}
                                                            </td>

                                                            <td className="invoice-history-notes">
                                                                {refund.reason || 'No reason provided.'}
                                                            </td>

                                                            <td>
                                                                {formatDate(refund.recordedAt || refund.createdAt)}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}

                                </div>
                            </>
                        )}

                    </section>
                )}

            </main>

            <Footer />
        </>
    );
}

export default Invoices;
