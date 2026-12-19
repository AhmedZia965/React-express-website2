import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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

function Invoices() {
    const { user } = useAuth();

    const [invoices, setInvoices] = useState([]);
    const [selectedInvoice, setSelectedInvoice] = useState(null);
    const [payments, setPayments] = useState([]);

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

    const handleViewInvoice = async (invoiceId) => {
        try {
            setIsDetailsLoading(true);
            setSelectedInvoice(null);
            setPayments([]);
            setError('');
            setMessage('');

            const response = await getInvoiceDetails(invoiceId);

            const invoice = response.invoice || response;
            const paymentHistory = response.payments || [];

            setSelectedInvoice(invoice);
            setPayments(paymentHistory);

            reset({
                amount: invoice.balanceDue > 0
                    ? String(invoice.balanceDue)
                    : '',
                reference: ''
            });
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to load invoice details.'
            );
        } finally {
            setIsDetailsLoading(false);
        }
    };

    const handlePaymentSubmit = async (data) => {
        if (!selectedInvoice) return;

        if (!isPaymentAuthorized) {
            setError('You are not authorized to submit payment for this invoice.');
            return;
        }

               if (Number(data.amount) !== Number(selectedInvoice.balanceDue)) {
            setFormError('amount', {
                type: 'manual',
                message: 'Payment must be for the entire outstanding balance.'
            });
            return;
        }

        const pendingPayment = payments.some(
            payment => payment.status === 'Pending'
        );

        if (pendingPayment) {
            setError('A payment is already awaiting Admin review.');
            return;
        }

        try {
            setIsSubmitting(true);
            setError('');
            setMessage('');

            const invoiceId = selectedInvoice._id;

            await submitInvoicePayment(invoiceId, {
                amount: data.amount,
                reference: data.reference.trim()
            });

            reset({
                amount: '',
                reference: ''
            });

            await handleViewInvoice(invoiceId);
            await fetchInvoices();

            setMessage(
                'Payment submitted successfully. It is awaiting Admin review.'
            );
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to submit payment.'
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    const getStatusClass = (status) => {
        switch (status) {
            case 'Paid':
            case 'Verified':
                return 'invoice-status-paid';

            case 'PartiallyPaid':
                return 'invoice-status-partial';

            case 'Pending':
                return 'invoice-status-pending';

            case 'Rejected':
                return 'invoice-status-rejected';

            default:
                return 'invoice-status-unpaid';
        }
    };

    const currentUserId = user?._id || user?.id;

    const isPaymentAuthorized = selectedInvoice &&
        String(selectedInvoice.paymentAuthorizedUser) === String(currentUserId);

    const hasPendingPayment = payments.some(
        payment => payment.status === 'Pending'
    );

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
                        <div className="invoices-table-wrapper">
                            <table className="invoices-table">
                                <thead>
                                    <tr>
                                        <th>Event</th>
                                        <th>Entry Type</th>
                                        <th>Amount Due</th>
                                        <th>Amount Paid</th>
                                        <th>Balance</th>
                                        <th>Status</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>

                                <tbody>
                                    {invoices.map(invoice => (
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
                                                {formatCurrency(invoice.amountDue)}
                                            </td>

                                            <td>
                                                {formatCurrency(invoice.amountPaid)}
                                            </td>

                                            <td>
                                                {formatCurrency(invoice.balanceDue)}
                                            </td>

                                            <td>
                                                <span className={`invoice-status ${getStatusClass(invoice.status)}`}>
                                                    {invoice.status}
                                                </span>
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
                                    ))}
                                </tbody>
                            </table>
                        </div>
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
                        ) : selectedInvoice && (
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

                                        <span className={`invoice-status ${getStatusClass(selectedInvoice.status)}`}>
                                            {selectedInvoice.status}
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
                                            <span>Original Fee</span>
                                            <strong>
                                                {formatCurrency(selectedInvoice.originalFee)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Discount</span>
                                            <strong>
                                                {selectedInvoice.discountPercentage}%
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Discount Amount</span>
                                            <strong>
                                                {formatCurrency(selectedInvoice.discountAmount)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Final Amount</span>
                                            <strong>
                                                {formatCurrency(selectedInvoice.amountDue)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Amount Paid</span>
                                            <strong>
                                                {formatCurrency(selectedInvoice.amountPaid)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Outstanding Balance</span>
                                            <strong className="invoice-balance">
                                                {formatCurrency(selectedInvoice.balanceDue)}
                                            </strong>
                                        </div>

                                    </div>
                                </div>

                                {Number(selectedInvoice.balanceDue) > 0 && (
                                    <div className="invoice-payment-card">

                                        <h3>Submit Payment</h3>

                                        {!isPaymentAuthorized ? (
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
                                                            max={selectedInvoice.balanceDue}
                                                            step="1"
                                                            placeholder="Enter payment amount"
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
                                )}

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
                                                    </tr>
                                                </thead>

                                                <tbody>
                                                    {payments.map(payment => (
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
                                                        </tr>
                                                    ))}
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