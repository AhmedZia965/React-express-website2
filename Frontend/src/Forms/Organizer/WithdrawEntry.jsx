
import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    getOrganizerEvents,
    getEventEntries,
    withdrawEntryOrganizer
} from '../../Services/OrganizerApi/organizerService';

import './WithdrawEntry.css';

const withdrawalSchema = z.object({
    eventId: z.string().min(1, 'Please select an event.'),
    registrationId: z.string().min(1, 'Please select an entry.'),
    reason: z.string()
        .trim()
        .min(5, 'Reason must contain at least 5 characters.')
        .max(500, 'Reason cannot exceed 500 characters.')
});

const WithdrawEntry = () => {
    const { eventId: routeEventId } = useParams();
    const navigate = useNavigate();
    const [events, setEvents] = useState([]);
    const [entries, setEntries] = useState([]);

    const [loadingEvents, setLoadingEvents] = useState(true);
    const [loadingEntries, setLoadingEntries] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [withdrawalResult, setWithdrawalResult] = useState(null);

    const {
        register,
        handleSubmit,
        watch,
        setValue,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(withdrawalSchema),
        defaultValues: {
            eventId: '',
            registrationId: '',
            reason: ''
        }
    });

    const selectedEventId = watch('eventId');
    const selectedRegistrationId = watch('registrationId');
    const reason = watch('reason');

    const fetchEvents = useCallback(async () => {
        try {
            setLoadingEvents(true);
            setError('');

            const response = await getOrganizerEvents();
            const organizerEvents = (response.events || [])
                .filter(event => !event.isCancelled);

            setEvents(organizerEvents);

            const preferred = organizerEvents.find(
                event => event._id === routeEventId
            ) || organizerEvents[0];
            if (preferred) {
                setValue('eventId', preferred._id);
            }
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your events.'
            );
        } finally {
            setLoadingEvents(false);
        }
    }, [setValue, routeEventId]);

    const fetchEntries = useCallback(async () => {
        if (!selectedEventId) {
            setEntries([]);
            return;
        }

        try {
            setLoadingEntries(true);
            setError('');
            setEntries([]);

            setValue('registrationId', '');

            const response = await getEventEntries(selectedEventId);

            const availableEntries = (response.entries || [])
                .filter(item =>
                    ['Confirmed', 'Waiting'].includes(item.entry?.status)
                );

            setEntries(availableEntries);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load event entries.'
            );
        } finally {
            setLoadingEntries(false);
        }
    }, [selectedEventId, setValue]);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    useEffect(() => {
        if (routeEventId && events.some(event => event._id === routeEventId)) {
            setValue('eventId', routeEventId);
        }
    }, [routeEventId, events, setValue]);

    useEffect(() => {
        if (selectedEventId) {
            fetchEntries();
        } else {
            setEntries([]);
        }
    }, [selectedEventId, fetchEntries]);

    const selectedEntry = entries.find(
        item => item.entry?._id === selectedRegistrationId
    )?.entry;

    const onSubmit = async data => {
        try {
            setSubmitting(true);
            setError('');
            setSuccess('');
            setWithdrawalResult(null);

            const response = await withdrawEntryOrganizer(
                data.eventId,
                data.registrationId,
                data.reason.trim()
            );

            setSuccess(
                response.message ||
                'Entry withdrawn successfully.'
            );

            setWithdrawalResult({ ...response.registration, refund: response.refund, promotedCount: response.promotedCount });

            reset({
                eventId: data.eventId,
                registrationId: '',
                reason: ''
            });

            await fetchEntries();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to withdraw the entry.'
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="organizer-withdraw-page">
                <div className="organizer-withdraw-container">

                    <div className="organizer-withdraw-header">
                        <h1>Withdraw Event Entry</h1>

                        <p>
                            Withdraw a participant or team entry from
                            one of your events. A valid reason is required.
                        </p>
                    </div>

                    {error && (
                        <div className="organizer-withdraw-message error">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div className="organizer-withdraw-message success">
                            {success}
                        </div>
                    )}

                    {withdrawalResult && (
                        <div className="organizer-withdraw-result">
                            <h3>Withdrawal Summary</h3>

                            <div>
                                <span>Event Code</span>
                                <strong>
                                    {withdrawalResult.eventCode}
                                </strong>
                            </div>

                            <div>
                                <span>Previous Status</span>
                                <strong>
                                    {withdrawalResult.previousStatus}
                                </strong>
                            </div>

                            <div>
                                <span>Current Status</span>
                                <strong>
                                    {withdrawalResult.status}
                                </strong>
                            </div>

                            <div>
                                <span>Waiting Entries Promoted</span>
                                <strong>
                                    {withdrawalResult.promotedCount ?? 0}
                                </strong>
                            </div>

                            {withdrawalResult.refund && (
                                <>
                                    <div>
                                        <span>Refund Entitlement (100% of verified)</span>
                                        <strong>
                                            PKR {withdrawalResult.refund.refundEntitlement}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Refund Still Due</span>
                                        <strong>
                                            PKR {withdrawalResult.refund.refundDue}
                                        </strong>
                                    </div>
                                </>
                            )}

                            <div>
                                <span>Withdrawal Time</span>
                                <strong>
                                    {withdrawalResult.withdrawnAt
                                        ? new Date(
                                            withdrawalResult.withdrawnAt
                                        ).toLocaleString('en-PK', {
                                            dateStyle: 'medium',
                                            timeStyle: 'short',
                                            timeZone: 'Asia/Karachi'
                                        })
                                        : 'Not available'}
                                </strong>
                            </div>
                        </div>
                    )}

                    {loadingEvents ? (
                        <div className="organizer-withdraw-empty">
                            Loading your events...
                        </div>
                    ) : events.length === 0 ? (
                        <div className="organizer-withdraw-empty">
                            <h3>No Events Found</h3>

                            <p>
                                You do not have any events to manage.
                            </p>
                        </div>
                    ) : (
                        <form
                            className="organizer-withdraw-form"
                            onSubmit={handleSubmit(onSubmit)}
                        >
                            <div className="organizer-withdraw-field">
                                <label htmlFor="withdrawEvent">
                                    Select Event
                                </label>

                                <select
                                    id="withdrawEvent"
                                    {...register('eventId', {
                                        onChange: (event) => {
                                            if (event.target.value) {
                                                navigate(`/organizer/events/${event.target.value}/withdraw`);
                                            }
                                        }
                                    })}
                                    disabled={submitting}
                                >
                                    <option value="">
                                        Select an event
                                    </option>

                                    {events.map(event => (
                                        <option
                                            key={event._id}
                                            value={event._id}
                                        >
                                            {event.code} - {event.title}
                                        </option>
                                    ))}
                                </select>

                                {errors.eventId && (
                                    <span className="organizer-withdraw-error">
                                        {errors.eventId.message}
                                    </span>
                                )}
                            </div>

                            <div className="organizer-withdraw-field">
                                <label htmlFor="withdrawEntry">
                                    Select Entry
                                </label>

                                <select
                                    id="withdrawEntry"
                                    {...register('registrationId')}
                                    disabled={
                                        !selectedEventId ||
                                        loadingEntries ||
                                        submitting
                                    }
                                >
                                    <option value="">
                                        {loadingEntries
                                            ? 'Loading entries...'
                                            : 'Select an entry'}
                                    </option>

                                    {entries.map(item => {
                                        const entry = item.entry;

                                        return (
                                            <option
                                                key={entry._id}
                                                value={entry._id}
                                            >
                                                {entry.entryType === 'Team'
                                                    ? entry.teamName
                                                    : entry.participant?.name}
                                                {' - '}
                                                {entry.status}
                                            </option>
                                        );
                                    })}
                                </select>

                                {errors.registrationId && (
                                    <span className="organizer-withdraw-error">
                                        {errors.registrationId.message}
                                    </span>
                                )}

                                {!loadingEntries &&
                                    selectedEventId &&
                                    entries.length === 0 && (
                                        <span className="organizer-withdraw-hint">
                                            No Confirmed or Waiting entries
                                            are available for withdrawal.
                                        </span>
                                    )}
                            </div>

                            {selectedEntry && (
                                <div className="organizer-withdraw-entry-details">
                                    <h3>Selected Entry Details</h3>

                                    <div>
                                        <span>Entry Type</span>
                                        <strong>
                                            {selectedEntry.entryType}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Entry Name</span>
                                        <strong>
                                            {selectedEntry.entryType === 'Team'
                                                ? selectedEntry.teamName
                                                : selectedEntry.participant?.name}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Current Status</span>
                                        <strong>
                                            {selectedEntry.status}
                                        </strong>
                                    </div>

                                    {selectedEntry.entryType === 'Team' && (
                                        <div>
                                            <span>Team Members</span>
                                            <strong>
                                                {selectedEntry.members?.length || 0}
                                            </strong>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="organizer-withdraw-field">
                                <label htmlFor="withdrawReason">
                                    Withdrawal Reason
                                </label>

                                <textarea
                                    id="withdrawReason"
                                    rows="5"
                                    placeholder="Explain why this entry is being withdrawn..."
                                    maxLength={500}
                                    {...register('reason')}
                                    disabled={submitting}
                                />

                                <div className="organizer-withdraw-character-count">
                                    {reason?.length || 0} / 500 characters
                                </div>

                                {errors.reason && (
                                    <span className="organizer-withdraw-error">
                                        {errors.reason.message}
                                    </span>
                                )}
                            </div>

                            <div className="organizer-withdraw-warning">
                                <strong>Important</strong>

                                <p>
                                    Withdrawing a confirmed entry releases
                                    its event place. Eligible waiting-list
                                    entries across open events may then be
                                    promoted automatically. This action
                                    cannot be reversed by submitting the
                                    same entry again.
                                </p>
                                <p>
                                    Organizer withdrawal entitles the payer to
                                    100% of verified payments. The outstanding
                                    balance and any pending payment submission
                                    are voided, and the roster is notified.
                                </p>
                            </div>

                            <button
                                type="submit"
                                className="organizer-withdraw-submit"
                                disabled={
                                    submitting ||
                                    loadingEntries ||
                                    !selectedEntry
                                }
                            >
                                {submitting
                                    ? 'Withdrawing Entry...'
                                    : 'Withdraw Entry'}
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
