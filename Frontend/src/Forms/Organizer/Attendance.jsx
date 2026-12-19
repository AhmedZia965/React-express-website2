
import { useState, useEffect, useCallback } from 'react';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    getOrganizerEvents,
    openEventAttendance,
    getEventAttendance,
    updateEventAttendance,
    finalizeEventAttendance
} from '../../Services/OrganizerApi/organizerService';

import './Attendance.css';

const formatDate = date => {
    if (!date) return 'Not available';

    return new Date(date).toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Karachi'
    });
};

const getStatusClass = status => {
    return status?.toLowerCase() || 'unknown';
};

const Attendance = () => {
    const [events, setEvents] = useState([]);
    const [selectedEventId, setSelectedEventId] = useState('');

    const [attendance, setAttendance] = useState(null);
    const [draftStatuses, setDraftStatuses] = useState({});

    const [loadingEvents, setLoadingEvents] = useState(true);
    const [loadingAttendance, setLoadingAttendance] = useState(false);
    const [opening, setOpening] = useState(false);
    const [saving, setSaving] = useState(false);
    const [finalizing, setFinalizing] = useState(false);

    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    const fetchEvents = useCallback(async () => {
        try {
            setLoadingEvents(true);
            setError('');

            const response = await getOrganizerEvents();
            const organizerEvents = response.events || [];

            setEvents(organizerEvents);

            if (organizerEvents.length > 0) {
                setSelectedEventId(currentId => {
                    const stillExists = organizerEvents.some(
                        event => event._id === currentId
                    );

                    return stillExists
                        ? currentId
                        : organizerEvents[0]._id;
                });
            } else {
                setSelectedEventId('');
                setAttendance(null);
                setDraftStatuses({});
            }
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your events.'
            );
        } finally {
            setLoadingEvents(false);
        }
    }, []);

    const fetchAttendance = useCallback(async () => {
        if (!selectedEventId) return;

        try {
            setLoadingAttendance(true);
            setError('');
            setMessage('');

            const response = await getEventAttendance(selectedEventId);
            const attendanceData = response.attendance;

            setAttendance(attendanceData);

            const statuses = {};

            attendanceData.entries.forEach(entry => {
                entry.members.forEach(member => {
                    const key =
                        `${entry.registrationId}:${member.participant}`;

                    statuses[key] = member.status;
                });
            });

            setDraftStatuses(statuses);
        } catch (err) {
            setAttendance(null);
            setDraftStatuses({});

            if (err.response?.status !== 404) {
                setError(
                    err.response?.data?.message ||
                    'Failed to load attendance.'
                );
            }
        } finally {
            setLoadingAttendance(false);
        }
    }, [selectedEventId]);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    useEffect(() => {
        if (selectedEventId) {
            fetchAttendance();
        }
    }, [selectedEventId, fetchAttendance]);

    const handleOpenAttendance = async () => {
        if (!selectedEventId) return;

        try {
            setOpening(true);
            setError('');
            setMessage('');

            await openEventAttendance(selectedEventId);

            await fetchAttendance();

            setMessage('Attendance opened successfully.');
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to open attendance.'
            );
        } finally {
            setOpening(false);
        }
    };

    const handleStatusChange = (
        registrationId,
        participantId,
        status
    ) => {
        const key = `${registrationId}:${participantId}`;

        setDraftStatuses(current => ({
            ...current,
            [key]: status
        }));
    };

    const getUpdates = () => {
        if (!attendance) return [];

        const updates = [];

        attendance.entries.forEach(entry => {
            entry.members.forEach(member => {
                const key =
                    `${entry.registrationId}:${member.participant}`;

                const currentStatus = draftStatuses[key];

                if (currentStatus !== member.status) {
                    updates.push({
                        registrationId: entry.registrationId,
                        participantId: member.participant,
                        status: currentStatus
                    });
                }
            });
        });

        return updates;
    };

    const handleSaveAttendance = async () => {
        const updates = getUpdates();

        if (updates.length === 0) {
            setMessage('There are no attendance changes to save.');
            return;
        }

        try {
            setSaving(true);
            setError('');
            setMessage('');

            await updateEventAttendance(
                selectedEventId,
                updates
            );

            await fetchAttendance();

            setMessage(
                `${updates.length} attendance record(s) saved successfully.`
            );
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to save attendance.'
            );
        } finally {
            setSaving(false);
        }
    };

    const handleFinalizeAttendance = async () => {
        const updates = getUpdates();

        if (updates.length > 0) {
            setError(
                'Save your attendance changes before finalizing.'
            );
            return;
        }

        const confirmed = window.confirm(
            'Are you sure you want to finalize attendance? This action cannot be undone.'
        );

        if (!confirmed) return;

        try {
            setFinalizing(true);
            setError('');
            setMessage('');

            await finalizeEventAttendance(selectedEventId);

            await fetchAttendance();

            setMessage(
                'Attendance finalized successfully. It is now locked.'
            );
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to finalize attendance.'
            );
        } finally {
            setFinalizing(false);
        }
    };

    const selectedEvent = events.find(
        event => event._id === selectedEventId
    );

    const hasUnsavedChanges = getUpdates().length > 0;

    const renderMember = (entry, member) => {
        const key =
            `${entry.registrationId}:${member.participant}`;

        const selectedStatus =
            draftStatuses[key] || member.status;

        const isLocked =
            attendance.isFinalized ||
            saving ||
            finalizing;

        return (
            <div
                className="attendance-member"
                key={member.participant}
            >
                <div className="attendance-member-info">
                    <strong>{member.name}</strong>
                    <span>{member.email}</span>

                    {member.markedBy && (
                        <small>
                            Marked by: {member.markedBy.name}
                        </small>
                    )}

                    {member.markedAt && (
                        <small>
                            Updated: {formatDate(member.markedAt)}
                        </small>
                    )}
                </div>

                <div className="attendance-member-action">
                    <span
                        className={`attendance-status ${getStatusClass(selectedStatus)}`}
                    >
                        {selectedStatus}
                    </span>

                    {!attendance.isFinalized && (
                        <select
                            value={selectedStatus}
                            disabled={isLocked}
                            onChange={event =>
                                handleStatusChange(
                                    entry.registrationId,
                                    member.participant,
                                    event.target.value
                                )
                            }
                        >
                            <option value="Pending">Pending</option>

                            <option
                                value="Present"
                                disabled={!member.canBeMarkedPresent}
                            >
                                Present
                            </option>

                            <option value="Absent">Absent</option>
                        </select>
                    )}

                    {!member.canBeMarkedPresent &&
                        selectedStatus !== 'Absent' && (
                            <small className="attendance-payment-warning">
                                Unpaid entry: Present is unavailable.
                            </small>
                        )}
                </div>
            </div>
        );
    };

    return (
        <>
            <Navbar />

            <main className="attendance-page">
                <div className="attendance-container">

                    <div className="attendance-header">
                        <div>
                            <h1>Event Attendance</h1>

                            <p>
                                Record participant attendance,
                                review payment eligibility and
                                finalize event attendance.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={async () => {
                                await fetchEvents();
                            }}
                            disabled={
                                loadingEvents ||
                                loadingAttendance ||
                                saving ||
                                finalizing
                            }
                        >
                            Refresh
                        </button>
                    </div>

                    {error && (
                        <div className="attendance-message error">
                            {error}
                        </div>
                    )}

                    {message && (
                        <div className="attendance-message success">
                            {message}
                        </div>
                    )}

                    {loadingEvents ? (
                        <div className="attendance-empty">
                            Loading your events...
                        </div>
                    ) : events.length === 0 ? (
                        <div className="attendance-empty">
                            <h3>No Events Found</h3>
                            <p>You have not created any events yet.</p>
                        </div>
                    ) : (
                        <>
                            <div className="attendance-selector">
                                <label htmlFor="attendanceEventSelect">
                                    Select Event
                                </label>

                                <select
                                    id="attendanceEventSelect"
                                    value={selectedEventId}
                                    onChange={event => {
                                        setSelectedEventId(event.target.value);
                                        setAttendance(null);
                                        setDraftStatuses({});
                                    }}
                                >
                                    {events.map(event => (
                                        <option
                                            key={event._id}
                                            value={event._id}
                                        >
                                            {event.code} - {event.title}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {loadingAttendance ? (
                                <div className="attendance-empty">
                                    Loading attendance...
                                </div>
                            ) : !attendance ? (
                                <section className="attendance-not-open">
                                    <h2>
                                        {selectedEvent?.title ||
                                            'Selected Event'}
                                    </h2>

                                    <p>
                                        Attendance has not been opened
                                        for this event.
                                    </p>

                                    <p>
                                        Attendance can only be opened
                                        after registration closes and
                                        the event has been scheduled.
                                    </p>

                                    <button
                                        type="button"
                                        onClick={handleOpenAttendance}
                                        disabled={opening || !selectedEvent}
                                    >
                                        {opening
                                            ? 'Opening Attendance...'
                                            : 'Open Attendance'}
                                    </button>
                                </section>
                            ) : (
                                <>
                                    <section className="attendance-overview">
                                        <div className="attendance-overview-header">
                                            <div>
                                                <span>
                                                    {attendance.eventCode}
                                                </span>

                                                <h2>
                                                    {attendance.eventTitle}
                                                </h2>

                                                <p>
                                                    {attendance.schedule?.venueName}
                                                    {' '}({attendance.schedule?.venueCode})
                                                </p>
                                            </div>

                                            <span
                                                className={`attendance-final-status ${
                                                    attendance.isFinalized
                                                        ? 'finalized'
                                                        : 'open'
                                                }`}
                                            >
                                                {attendance.isFinalized
                                                    ? 'Finalized'
                                                    : 'Attendance Open'}
                                            </span>
                                        </div>

                                        <div className="attendance-schedule">
                                            <div>
                                                <span>Festival Day</span>
                                                <strong>
                                                    Day {attendance.schedule?.festivalDay}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Session Start</span>
                                                <strong>
                                                    {formatDate(
                                                        attendance.schedule?.sessionStart
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Session End</span>
                                                <strong>
                                                    {formatDate(
                                                        attendance.schedule?.sessionEnd
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Opened At</span>
                                                <strong>
                                                    {formatDate(attendance.openedAt)}
                                                </strong>
                                            </div>
                                        </div>
                                    </section>

                                    <section className="attendance-summary">
                                        <h2>Attendance Summary</h2>

                                        <div className="attendance-summary-grid">
                                            {[
                                                ['Entries', attendance.summary?.totalEntries],
                                                ['Participants', attendance.summary?.totalParticipants],
                                                ['Present', attendance.summary?.present],
                                                ['Absent', attendance.summary?.absent],
                                                ['Pending', attendance.summary?.pending],
                                                ['Unpaid Entries', attendance.summary?.unpaidEntries]
                                            ].map(([label, value]) => (
                                                <div key={label}>
                                                    <span>{label}</span>
                                                    <strong>{value ?? 0}</strong>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    <section className="attendance-list">
                                        <div className="attendance-list-header">
                                            <div>
                                                <h2>Frozen Attendance Roster</h2>

                                                <p>
                                                    Only participants recorded
                                                    when attendance was opened
                                                    appear here.
                                                </p>
                                            </div>

                                            <span>
                                                {attendance.entries.length} entries
                                            </span>
                                        </div>

                                        {attendance.entries.length === 0 ? (
                                            <div className="attendance-empty">
                                                No confirmed entries were
                                                recorded for this event.
                                            </div>
                                        ) : (
                                            attendance.entries.map(entry => (
                                                <article
                                                    className="attendance-entry-card"
                                                    key={entry.registrationId}
                                                >
                                                    <div className="attendance-entry-header">
                                                        <div>
                                                            <span>
                                                                {entry.entryType}
                                                            </span>

                                                            <h3>
                                                                {entry.entryType === 'Team'
                                                                    ? entry.teamName
                                                                    : entry.members[0]?.name}
                                                            </h3>

                                                            <small>
                                                                Registration ID: {entry.registrationId}
                                                            </small>
                                                        </div>

                                                        <div className="attendance-payment">
                                                            <span>Invoice</span>

                                                            <strong
                                                                className={
                                                                    entry.payment.isFullyPaid
                                                                        ? 'paid'
                                                                        : 'unpaid'
                                                                }
                                                            >
                                                                {entry.payment.status}
                                                            </strong>

                                                            <small>
                                                                Balance: {entry.payment.balanceDue ?? 'Unavailable'}
                                                            </small>
                                                        </div>
                                                    </div>

                                                    <div className="attendance-members">
                                                        {entry.members.map(member =>
                                                            renderMember(entry, member)
                                                        )}
                                                    </div>
                                                </article>
                                            ))
                                        )}
                                    </section>

                                    {attendance.isFinalized ? (
                                        <section className="attendance-finalized-panel">
                                            <h3>Attendance Finalized</h3>

                                            <p>
                                                This attendance record is
                                                permanently locked.
                                            </p>

                                            <p>
                                                Finalized at: {formatDate(attendance.finalizedAt)}
                                            </p>

                                            <p>
                                                Finalized by: {attendance.finalizedBy?.name || 'Organizer'}
                                            </p>
                                        </section>
                                    ) : (
                                        <section className="attendance-actions">
                                            <div>
                                                <h3>Attendance Actions</h3>

                                                <p>
                                                    Save your changes before
                                                    finalizing attendance.
                                                </p>
                                            </div>

                                            <div className="attendance-action-buttons">
                                                <button
                                                    type="button"
                                                    className="attendance-save-button"
                                                    onClick={handleSaveAttendance}
                                                    disabled={
                                                        saving ||
                                                        finalizing ||
                                                        !hasUnsavedChanges
                                                    }
                                                >
                                                    {saving
                                                        ? 'Saving...'
                                                        : 'Save Attendance'}
                                                </button>

                                                <button
                                                    type="button"
                                                    className="attendance-finalize-button"
                                                    onClick={handleFinalizeAttendance}
                                                    disabled={
                                                        saving ||
                                                        finalizing ||
                                                        hasUnsavedChanges ||
                                                        attendance.summary?.pending > 0
                                                    }
                                                >
                                                    {finalizing
                                                        ? 'Finalizing...'
                                                        : 'Finalize Attendance'}
                                                </button>
                                            </div>

                                            {hasUnsavedChanges && (
                                                <p className="attendance-unsaved">
                                                    You have unsaved attendance changes.
                                                </p>
                                            )}
                                        </section>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </div>
            </main>

            <Footer />
        </>
    );
};

export default Attendance;
