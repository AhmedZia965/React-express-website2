import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import {
    getPendingPayments,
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

function Payments() {
    const [payments, setPayments] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [processingId, setProcessingId] = useState(null);
    const [rejectingPayment, setRejectingPayment] = useState(null);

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
        } catch (error) {
            setError(
                error.response?.data?.message ||
                error.message ||
                'Failed to load pending payments.'
            );
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchPayments();
    }, []);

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

            setMessage(
                response.message || 'Payment verified successfully.'
            );

            await fetchPayments();
        } catch (error) {
            setError(
                error.response?.data?.message ||
                error.message ||
                'Failed to verify payment.'
            );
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

            setMessage(
                response.message || 'Payment rejected successfully.'
            );

            setRejectingPayment(null);
            reset({ reason: '' });

            await fetchPayments();
        } catch (error) {
            setError(
                error.response?.data?.message ||
                error.message ||
                'Failed to reject payment.'
            );
        } finally {
            setProcessingId(null);
        }
    };

    const formatDate = (date) => {
        if (!date) {
            return 'Not available';
        }

        return new Date(date).toLocaleString('en-PK', {
            timeZone: 'Asia/Karachi',
            dateStyle: 'medium',
            timeStyle: 'short'
        });
    };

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
                            longer displayed here.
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
                                    {payments.map(payment => (
                                        <tr key={payment._id}>
                                            <td>
                                                <div className="payments-participant">
                                                    <strong>
                                                        {payment.participant?.name || 'Unknown'}
                                                    </strong>

                                                    <span>
                                                        {payment.participant?.email || 'Not available'}
                                                    </span>
                                                </div>
                                            </td>

                                            <td>
                                                <div className="payments-event">
                                                    <strong>
                                                        {payment.event?.title || 'Unknown Event'}
                                                    </strong>

                                                    <span>
                                                        {payment.event?.code || ''}
                                                    </span>
                                                </div>
                                            </td>

                                            <td>
                                                <div className="payments-entry">
                                                    <strong>
                                                        {payment.entry?.entryType || 'Entry'}
                                                    </strong>

                                                    <span>
                                                        {payment.entry?.teamName || 'Individual'}
                                                    </span>
                                                </div>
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
                                            </td>

                                            <td>
                                                {formatDate(payment.submittedAt)}
                                            </td>

                                            <td>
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
                                            </td>
                                        </tr>
                                    ))}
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

                </section>
            </main>

            <Footer />
        </>
    );
}

export default Payments;