
import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';

import {
    getMyRegistrations,
    getMyInvoices,
    withdrawEntry
} from '../../Services/ParticipantApi/participantService';

import './WithdrawEntry.css';

const withdrawSchema = z.object({
    registrationId: z.string().min(1, 'Please select a registration.'),
    confirmWithdrawal: z.boolean().refine(
        value => value === true,
        'Please confirm before withdrawing.'
    )
});

const WithdrawEntry = () => {
    const { user } = useAuth();

    const [registrations, setRegistrations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [result, setResult] = useState(null);
    const [invoicesByEntry, setInvoicesByEntry] = useState({});

    const {
        register,
        handleSubmit,
        watch,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(withdrawSchema),
        defaultValues: {
            registrationId: '',
            confirmWithdrawal: false
        }
    });

    const selectedRegistrationId = watch('registrationId');

    const fetchRegistrations = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            const [response, invoiceResponse] = await Promise.all([
                getMyRegistrations(),
                getMyInvoices().catch(() => ({ invoices: [] }))
            ]);
            const invoiceList = Array.isArray(invoiceResponse)
                ? invoiceResponse
                : invoiceResponse.invoices || [];
            setInvoicesByEntry(Object.fromEntries(
                invoiceList.map(invoice => [
                    String(invoice.entry?._id || invoice.entry),
                    invoice
                ])
            ));

            const myRegistrations = (
                response.registrations || []
            ).filter(registration => {
                const isIndividual =
                    registration.entryType === 'Individual' &&
                    (
                        registration.participant?._id ||
                        registration.participant
                    )?.toString() === user?._id?.toString();

                const isTeamCaptain =
                    registration.entryType === 'Team' &&
                    (
                        registration.captain?._id ||
                        registration.captain
                    )?.toString() === user?._id?.toString();

                return (
                    ['Confirmed', 'Waiting'].includes(registration.status) &&
                    !registration.event?.isCancelled &&
                    (isIndividual || isTeamCaptain)
                );
            });

            setRegistrations(myRegistrations);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your registrations.'
            );
        } finally {
            setLoading(false);
        }
    }, [user]);

    useEffect(() => {
        if (user?._id) {
            fetchRegistrations();
        }
    }, [user, fetchRegistrations]);

    const selectedRegistration = registrations.find(
        registration => registration._id === selectedRegistrationId
    );

    const onSubmit = async data => {
        try {
            setSubmitting(true);
            setError('');
            setSuccess('');
            setResult(null);

            const response = await withdrawEntry(data.registrationId);

            const registration = response.registration;

            setResult(registration);
            setSuccess(
                `${response.message} Event: ${registration.eventCode}. ` +
                `Status: ${registration.status}. ` +
                `Waiting-list entries promoted: ${registration.promotedCount}.`
            );

            reset();

            await fetchRegistrations();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to withdraw your registration.'
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="withdraw-entry-page">
                <div className="withdraw-entry-container">

                    <div className="withdraw-entry-header">
                        <h1>Withdraw Registration</h1>

                        <p>
                            Withdraw your confirmed or waiting-list
                            registration before the event closes.
                        </p>
                    </div>

                    {error && (
                        <div className="withdraw-entry-message error">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div className="withdraw-entry-message success">
                            {success}
                            {result?.refund && (
                                <p>
                                    Refund entitlement ({result.refund.refundPercentage}% of
                                    verified payments): PKR {result.refund.refundEntitlement}.
                                    Refund still due: PKR {result.refund.refundDue}.
                                    Outstanding balance and any pending payment
                                    submission have been voided.
                                </p>
                            )}
                            {result?.refund?.invoiceId && (
                                <p>
                                    <Link to={`/participant/invoices?invoiceId=${result.refund.invoiceId}`}>
                                        View your statement
                                    </Link>
                                    {' · '}
                                    <Link to="/participant/notifications">
                                        View notifications
                                    </Link>
                                </p>
                            )}
                        </div>
                    )}

                    {loading ? (
                        <div className="withdraw-entry-empty">
                            Loading your registrations...
                        </div>
                    ) : registrations.length === 0 ? (
                        <div className="withdraw-entry-empty">
                            <h3>No Withdrawable Registrations</h3>

                            <p>
                                You currently have no confirmed or
                                waiting-list entries that you are
                                authorized to withdraw.
                            </p>
                        </div>
                    ) : (
                        <form
                            className="withdraw-entry-form"
                            onSubmit={handleSubmit(onSubmit)}
                        >
                            <div className="withdraw-entry-field">
                                <label htmlFor="registrationId">
                                    Select Registration
                                </label>

                                <select
                                    id="registrationId"
                                    {...register('registrationId')}
                                >
                                    <option value="">
                                        Choose a registration
                                    </option>

                                    {registrations.map(registration => (
                                        <option
                                            key={registration._id}
                                            value={registration._id}
                                        >
                                            {registration.event?.code ||
                                                registration.eventCode ||
                                                'Event'} - {
                                                registration.entryType === 'Team'
                                                    ? registration.teamName
                                                    : 'Individual Entry'
                                            } ({registration.status})
                                        </option>
                                    ))}
                                </select>

                                {errors.registrationId && (
                                    <span className="withdraw-entry-error">
                                        {errors.registrationId.message}
                                    </span>
                                )}
                            </div>

                            {selectedRegistration && (
                                <div className="withdraw-entry-details">
                                    <h3>Registration Details</h3>

                                    <div>
                                        <span>Event Code</span>
                                        <strong>
                                            {selectedRegistration.event?.code ||
                                                selectedRegistration.eventCode ||
                                                'N/A'}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Event Title</span>
                                        <strong>
                                            {selectedRegistration.event?.title ||
                                                'Event'}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Entry Type</span>
                                        <strong>
                                            {selectedRegistration.entryType}
                                        </strong>
                                    </div>

                                    {selectedRegistration.entryType === 'Team' && (
                                        <div>
                                            <span>Team Name</span>
                                            <strong>
                                                {selectedRegistration.teamName}
                                            </strong>
                                        </div>
                                    )}

                                    <div>
                                        <span>Current Status</span>
                                        <strong>
                                            {selectedRegistration.status}
                                        </strong>
                                    </div>

                                    {(() => {
                                        const invoice = invoicesByEntry[selectedRegistration._id];
                                        const verified = Number(
                                            invoice?.verifiedAmount ??
                                            invoice?.statement?.verifiedAmount ??
                                            invoice?.amountPaid ?? 0
                                        );
                                        const entitlement = Math.floor((verified * 90 + 50) / 100);
                                        const balance = Number(
                                            invoice?.outstandingBalance ??
                                            invoice?.statement?.outstandingBalance ??
                                            invoice?.balanceDue ?? 0
                                        );
                                        const hasPending = (invoice?.payments || [])
                                            .some(payment => payment.status === 'Pending');
                                        return selectedRegistration.status === 'Confirmed' ? (
                                            <>
                                                <div>
                                                    <span>Verified payments</span>
                                                    <strong>PKR {verified.toLocaleString('en-PK')}</strong>
                                                </div>
                                                <div>
                                                    <span>Voluntary refund preview (90%)</span>
                                                    <strong>PKR {entitlement.toLocaleString('en-PK')}</strong>
                                                </div>
                                                <div>
                                                    <span>Outstanding balance voided</span>
                                                    <strong>PKR {balance.toLocaleString('en-PK')}</strong>
                                                </div>
                                                {hasPending && (
                                                    <div>
                                                        <span>Pending payment</span>
                                                        <strong>Will be voided</strong>
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <div>
                                                <span>Refund</span>
                                                <strong>Waiting entries have no invoice or refund</strong>
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}

                            <div className="withdraw-entry-warning">
                                <strong>Important:</strong>

                                <p>
                                    Withdrawing a confirmed registration
                                    releases its place and may allow an
                                    eligible waiting-list entry to be promoted.
                                </p>

                                <p>
                                    Withdrawing a waiting-list entry does
                                    not release a confirmed place.
                                </p>

                                <p>
                                    For team entries, the roster becomes
                                    unlocked after withdrawal.
                                </p>

                                <p>
                                    This action is available only before
                                    the event registration closes.
                                </p>

                                <p>
                                    Voluntary withdrawal refunds 90% of
                                    verified payments (rounded to the nearest
                                    rupee). Your statement remains available
                                    after withdrawal.
                                </p>
                            </div>

                            <div className="withdraw-entry-confirm">
                                <input
                                    type="checkbox"
                                    id="confirmWithdrawal"
                                    {...register('confirmWithdrawal')}
                                />

                                <label htmlFor="confirmWithdrawal">
                                    I understand and confirm that I want
                                    to withdraw this registration.
                                </label>
                            </div>

                            {errors.confirmWithdrawal && (
                                <span className="withdraw-entry-error">
                                    {errors.confirmWithdrawal.message}
                                </span>
                            )}

                            <button
                                type="submit"
                                disabled={submitting}
                            >
                                {submitting
                                    ? 'Withdrawing...'
                                    : 'Withdraw Registration'}
                            </button>
                        </form>
                    )}

                </div>
            </main>

            <Footer />
        </>
    );
};

export default WithdrawEntry;
