import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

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

    const parsed = new Date(date);

    if (Number.isNaN(parsed.getTime())) return 'Not available';

    return parsed.toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Karachi'
    });
};

const getStatusClass = status => {
    return String(status || 'unknown')
        .toLowerCase()
        .replace(/[^a-z]/g, '') || 'unknown';
};

// --- Defensive accessors: new contract fields with old-field fallbacks ---

const eventIdOf = event =>
    event?._id || event?.id || event?.eventId || '';

const participantIdOf = member => {
    if (!member) return '';

    if (member.participantId) return member.participantId;

    if (typeof member.participant === 'string') return member.participant;

    return (
        member.participant?._id ||
        member.participant?.id ||
        member._id ||
        member.id ||
        ''
    );
};

const registrationIdOf = entry =>
    entry?.registrationId || entry?._id || entry?.id || '';

const actorName = actor => {
    if (!actor) return 'Not available';
    if (typeof actor === 'string') return actor;

    return actor.name || actor.email || 'Organizer';
};

// 'NotOpened' | 'Open' | 'Finalized', or null when the payload carries no
// attendance state at all (older backend) so we do not invent a status.
const attendanceStatusOf = event => {
    if (!event) return null;

    if (event.attendanceStatus) return event.attendanceStatus;
    if (event.attendanceFinalized) return 'Finalized';
    if (event.attendanceOpened) return 'Open';

    if (
        event.attendanceOpened === false ||
        event.attendanceFinalized === false ||
        typeof event.canOpenAttendance === 'boolean'
    ) {
        return 'NotOpened';
    }

    return null;
};

const attendanceStatusLabel = status => {
    if (status === 'Finalized') return 'Finalized';
    if (status === 'Open') return 'Attendance open';
    if (status === 'NotOpened') return 'Not opened';

    return '';
};

const isOpenedStatus = status =>
    status === 'Open' || status === 'Finalized';

const venueLabel = schedule => {
    if (!schedule) return 'Venue unavailable';

    const name =
        schedule.venueName ||
        (typeof schedule.venue === 'string'
            ? schedule.venue
            : schedule.venue?.name || schedule.venue?.title);
    const code = schedule.venueCode || schedule.venue?.code;

    if (!name) return 'Venue unavailable';

    return code ? `${name} (${code})` : name;
};

const formatMoney = value =>
    value === null || value === undefined || value === ''
        ? 'Unavailable'
        : `PKR ${value}`;

const qualificationOf = entry => {
    if (entry?.qualification) return entry.qualification;

    // Older payloads only carried eligibility fields on the entry itself.
    if (entry?.eligibilityStatus || entry?.exclusionReason) {
        return {
            status: entry.eligibilityStatus || 'Pending',
            reason: entry.exclusionReason || '',
            presentCount: entry.presentCount,
            requiredPresentCount: entry.requiredPresentCount,
            submittedRosterSize: entry.submittedRosterSize,
            captainPresent: entry.captainPresent
        };
    }

    return null;
};

const captainNameOf = entry => {
    const captain = entry?.originalCaptain || entry?.captain;

    if (!captain) return '';

    if (typeof captain === 'string') {
        const member = (entry.members || []).find(
            item => participantIdOf(item) === captain
        );

        return member?.name || '';
    }

    return captain.name || captain.email || '';
};

const isCaptainMember = (entry, member) => {
    if (typeof member?.isCaptain === 'boolean') return member.isCaptain;

    const captain = entry?.originalCaptain || entry?.captain;
    const captainId =
        typeof captain === 'string'
            ? captain
            : captain?._id || captain?.id || captain?.participantId || '';

    return Boolean(
        captainId && captainId === participantIdOf(member)
    );
};

const Attendance = () => {
    const { eventId: routeEventId } = useParams();
    const navigate = useNavigate();

    const [events, setEvents] = useState([]);
    const [selectedEventId, setSelectedEventId] = useState(
        routeEventId || ''
    );

    const [attendance, setAttendance] = useState(null);
    // Details from the 404 "not opened" payload, when the server sends them.
    const [notOpenInfo, setNotOpenInfo] = useState(null);
    const [draftStatuses, setDraftStatuses] = useState({});

    const [loadingEvents, setLoadingEvents] = useState(true);
    const [loadingAttendance, setLoadingAttendance] = useState(false);
    const [opening, setOpening] = useState(false);
    const [saving, setSaving] = useState(false);
    const [finalizing, setFinalizing] = useState(false);

    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    const applyAttendance = useCallback(attendanceData => {
        setAttendance(attendanceData || null);
        setNotOpenInfo(null);

        const statuses = {};

        (attendanceData?.entries || []).forEach(entry => {
            (entry.members || []).forEach(member => {
                const key =
                    `${registrationIdOf(entry)}:${participantIdOf(member)}`;

                statuses[key] = member.status;
            });
        });

        setDraftStatuses(statuses);
    }, []);

    const fetchEvents = useCallback(async () => {
        try {
            setLoadingEvents(true);

            const response = await getOrganizerEvents();
            const organizerEvents = response.events || [];

            setEvents(organizerEvents);

            if (organizerEvents.length > 0) {
                setSelectedEventId(currentId => {
                    // The route param wins, then the current selection,
                    // then the first event whose attendance is already
                    // open/finalized or can be opened.
                    if (
                        routeEventId &&
                        organizerEvents.some(
                            event => eventIdOf(event) === routeEventId
                        )
                    ) {
                        return routeEventId;
                    }

                    if (
                        currentId &&
                        organizerEvents.some(
                            event => eventIdOf(event) === currentId
                        )
                    ) {
                        return currentId;
                    }

                    const preferred = organizerEvents.find(event => {
                        const status = attendanceStatusOf(event);

                        return (
                            isOpenedStatus(status) ||
                            event.canOpenAttendance === true
                        );
                    });

                    return eventIdOf(preferred || organizerEvents[0]);
                });
            } else if (!routeEventId) {
                setSelectedEventId('');
                setAttendance(null);
                setNotOpenInfo(null);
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
    }, [routeEventId]);

    const fetchAttendance = useCallback(
        async (eventId, options = {}) => {
            const targetId = eventId || selectedEventId;

            if (!targetId) return null;

            try {
                setLoadingAttendance(true);

                if (!options.keepMessages) {
                    setError('');
                    setMessage('');
                }

                const response = await getEventAttendance(targetId);
                const attendanceData = response.attendance || null;

                if (attendanceData) {
                    applyAttendance(attendanceData);
                } else {
                    setAttendance(null);
                    setDraftStatuses({});
                    setNotOpenInfo({
                        canOpen: response.canOpen,
                        canOpenReason: response.canOpenReason,
                        attendanceStatus: response.attendanceStatus,
                        event: response.event || null,
                        message: response.message || ''
                    });
                }

                return attendanceData;
            } catch (err) {
                const payload = err.response?.data || {};

                if (err.response?.status === 404) {
                    // Attendance simply has not been opened yet; the
                    // payload may explain whether it can be opened.
                    setAttendance(null);
                    setDraftStatuses({});
                    setNotOpenInfo({
                        canOpen: payload.canOpen,
                        canOpenReason: payload.canOpenReason,
                        attendanceStatus: payload.attendanceStatus,
                        event: payload.event || null,
                        message: payload.message || ''
                    });

                    if (!options.keepMessages) {
                        setError('');
                    }
                } else {
                    setAttendance(null);
                    setDraftStatuses({});
                    setNotOpenInfo(null);

                    if (!options.keepMessages) {
                        setError(
                            payload.message ||
                            'Failed to load attendance.'
                        );
                    }
                }

                return null;
            } finally {
                setLoadingAttendance(false);
            }
        },
        [selectedEventId, applyAttendance]
    );

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    // Keep the selection in step with /organizer/events/:eventId/attendance
    // (including back/forward navigation). /organizer/attendance has no
    // param and keeps its previous default-selection behaviour.
    useEffect(() => {
        if (routeEventId && routeEventId !== selectedEventId) {
            setSelectedEventId(routeEventId);
            setAttendance(null);
            setNotOpenInfo(null);
            setDraftStatuses({});
        }
        // selectedEventId is read only to avoid redundant resets.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeEventId]);

    useEffect(() => {
        if (selectedEventId) {
            fetchAttendance(selectedEventId);
        }
    }, [selectedEventId, fetchAttendance]);

    const handleSelectEvent = nextEventId => {
        setSelectedEventId(nextEventId);
        setAttendance(null);
        setNotOpenInfo(null);
        setDraftStatuses({});

        if (nextEventId) {
            navigate(`/organizer/events/${nextEventId}/attendance`);
        }
    };

    const handleRefresh = async () => {
        setError('');
        setMessage('');

        await fetchEvents();

        if (selectedEventId) {
            await fetchAttendance(selectedEventId, {
                keepMessages: true
            });
        }
    };

    // On a version conflict, reload the server's current attendance (or
    // apply the copy it sent) and keep its message visible.
    const handleConflict = async err => {
        const payload = err.response?.data || {};
        const serverMessage =
            payload.message ||
            'Attendance was changed by someone else. The latest record has been reloaded.';

        const reloaded = await fetchAttendance(selectedEventId, {
            keepMessages: true
        });

        if (!reloaded && payload.currentAttendance) {
            applyAttendance(payload.currentAttendance);
        }

        setMessage('');
        setError(serverMessage);
    };

    const handleOpenAttendance = async () => {
        if (!selectedEventId) return;

        try {
            setOpening(true);
            setError('');
            setMessage('');

            const response = await openEventAttendance(selectedEventId);

            if (response?.attendance) {
                applyAttendance(response.attendance);
            } else {
                await fetchAttendance(selectedEventId, {
                    keepMessages: true
                });
            }

            // Refresh selector statuses without losing the selection.
            await fetchEvents();

            setMessage(
                response?.message || 'Attendance opened successfully.'
            );
        } catch (err) {
            if (err.response?.status === 409) {
                await handleConflict(err);
            } else {
                setError(
                    err.response?.data?.message ||
                    'Failed to open attendance.'
                );

                // The reason it cannot be opened may have changed.
                await fetchAttendance(selectedEventId, {
                    keepMessages: true
                });
            }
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

        (attendance.entries || []).forEach(entry => {
            (entry.members || []).forEach(member => {
                const registrationId = registrationIdOf(entry);
                const participantId = participantIdOf(member);
                const key = `${registrationId}:${participantId}`;
                const currentStatus = draftStatuses[key];

                if (
                    currentStatus &&
                    currentStatus !== member.status
                ) {
                    updates.push({
                        registrationId,
                        participantId,
                        status: currentStatus
                    });
                }
            });
        });

        return updates;
    };

    // Required by the server on both save and finalize: always send
    // the version of the record currently loaded (refreshed after
    // every reload, including the reload following a 409). A freshly
    // opened record is version 0.
    const attendanceVersion =
        attendance?.attendanceVersion ?? attendance?.version ?? 0;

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

            const response = await updateEventAttendance(
                selectedEventId,
                updates,
                attendanceVersion
            );

            if (response?.attendance) {
                applyAttendance(response.attendance);
            } else {
                await fetchAttendance(selectedEventId, {
                    keepMessages: true
                });
            }

            setMessage(
                response?.message ||
                `${updates.length} attendance record(s) saved successfully.`
            );
        } catch (err) {
            if (err.response?.status === 409) {
                await handleConflict(err);
            } else {
                setError(
                    err.response?.data?.message ||
                    'Failed to save attendance.'
                );
            }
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

            const response = await finalizeEventAttendance(
                selectedEventId,
                attendanceVersion
            );

            if (response?.attendance) {
                applyAttendance(response.attendance);
            } else {
                await fetchAttendance(selectedEventId, {
                    keepMessages: true
                });
            }

            await fetchEvents();

            setMessage(
                response?.message ||
                'Attendance finalized successfully. It is now locked.'
            );
        } catch (err) {
            if (err.response?.status === 409) {
                await handleConflict(err);
            } else {
                setError(
                    err.response?.data?.message ||
                    'Failed to finalize attendance.'
                );
            }
        } finally {
            setFinalizing(false);
        }
    };

    const selectedEvent =
        events.find(event => eventIdOf(event) === selectedEventId) ||
        notOpenInfo?.event ||
        null;

    const hasUnsavedChanges = getUpdates().length > 0;

    // Selected event's attendance state, preferring what the attendance
    // request itself just told us over the (possibly staler) event list.
    const selectedStatus = attendance
        ? attendance.isFinalized
            ? 'Finalized'
            : 'Open'
        : notOpenInfo?.attendanceStatus ||
          attendanceStatusOf(selectedEvent);

    const canOpen =
        notOpenInfo?.canOpen ??
        selectedEvent?.canOpenAttendance ??
        // Older payloads did not say; keep the previous behaviour of
        // letting the organizer try and surfacing the server's answer.
        true;

    const canOpenReason =
        notOpenInfo?.canOpenReason ||
        selectedEvent?.canOpenAttendanceReason ||
        '';

    const isFinalized = Boolean(attendance?.isFinalized);
    const canEdit =
        attendance?.canEdit ?? (attendance ? !isFinalized : false);
    const canEditReason = attendance?.canEditReason || '';

    const savedPendingCount =
        attendance?.pendingCount ??
        attendance?.summary?.pending ??
        (attendance?.entries || []).reduce(
            (total, entry) =>
                total +
                (entry.members || []).filter(
                    member => member.status === 'Pending'
                ).length,
            0
        );

    const canFinalize =
        attendance?.canFinalize ??
        (attendance ? !isFinalized && savedPendingCount === 0 : false);
    const canFinalizeReason = attendance?.canFinalizeReason || '';

    const finalizeDisabledReason = !attendance || isFinalized
        ? ''
        : hasUnsavedChanges
          ? 'Save your attendance changes before finalizing.'
          : savedPendingCount > 0
            ? `${savedPendingCount} participant(s) are still Pending. ` +
              'Mark everyone Present or Absent before finalizing.'
            : !canFinalize
              ? canFinalizeReason ||
                'Attendance cannot be finalized yet.'
              : '';

    const renderMember = (entry, member) => {
        const registrationId = registrationIdOf(entry);
        const participantId = participantIdOf(member);
        const key = `${registrationId}:${participantId}`;

        const selectedStatus =
            draftStatuses[key] || member.status;

        const payment = entry.payment || {};
        const canBeMarkedPresent =
            member.canBeMarkedPresent ??
            payment.isFullySettled ??
            payment.isFullyPaid ??
            true;
        const presentUnavailableReason =
            member.presentUnavailableReason ||
            payment.settlementReason ||
            'Unpaid entry: Present is unavailable.';

        const isLocked =
            isFinalized || !canEdit || saving || finalizing;

        return (
            <div
                className="attendance-member"
                key={participantId || member.email || member.name}
            >
                <div className="attendance-member-info">
                    <strong>
                        {member.name}
                        {isCaptainMember(entry, member) && (
                            <span className="attendance-captain-badge">
                                Captain
                            </span>
                        )}
                    </strong>
                    <span>{member.email}</span>

                    {member.markedBy && (
                        <small>
                            Marked by: {actorName(member.markedBy)}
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

                    {!isFinalized && (
                        <select
                            value={selectedStatus}
                            disabled={isLocked}
                            aria-label={`Attendance for ${member.name || 'participant'}`}
                            onChange={event =>
                                handleStatusChange(
                                    registrationId,
                                    participantId,
                                    event.target.value
                                )
                            }
                        >
                            <option value="Pending">Pending</option>

                            <option
                                value="Present"
                                disabled={!canBeMarkedPresent}
                                title={
                                    canBeMarkedPresent
                                        ? undefined
                                        : presentUnavailableReason
                                }
                            >
                                Present
                            </option>

                            <option value="Absent">Absent</option>
                        </select>
                    )}

                    {!canBeMarkedPresent && !isFinalized && (
                        <small className="attendance-payment-warning">
                            {presentUnavailableReason}
                        </small>
                    )}
                </div>
            </div>
        );
    };

    const renderEntry = entry => {
        const registrationId = registrationIdOf(entry);
        const members = entry.members || [];
        const payment = entry.payment || {};
        const qualification = qualificationOf(entry);
        const eventFormat =
            attendance.eventFormat || selectedEvent?.format || '';
        const isWorkshop =
            eventFormat === 'Workshop' ||
            qualification?.status === 'NotApplicable';

        const rosterSize =
            entry.submittedRosterSize ??
            entry.rosterSize ??
            qualification?.submittedRosterSize ??
            members.length;

        // Live counts from the draft so the organizer sees the effect of
        // unsaved marks; fall back to the server's counts when there is
        // no member list to count.
        const draftCount = status =>
            members.filter(member => {
                const key =
                    `${registrationId}:${participantIdOf(member)}`;

                return (draftStatuses[key] || member.status) === status;
            }).length;

        const presentCount =
            members.length > 0
                ? draftCount('Present')
                : entry.presentCount ??
                  qualification?.presentCount ??
                  0;
        const absentCount =
            members.length > 0
                ? draftCount('Absent')
                : entry.absentCount ?? 0;
        const pendingCount =
            members.length > 0
                ? draftCount('Pending')
                : entry.pendingCount ?? 0;
        const requiredPresentCount =
            entry.requiredPresentCount ??
            qualification?.requiredPresentCount;

        const captain = members.find(member =>
            isCaptainMember(entry, member)
        );
        const captainPresent =
            captain && members.length > 0
                ? (draftStatuses[
                      `${registrationId}:${participantIdOf(captain)}`
                  ] || captain.status) === 'Present'
                : entry.captainPresent ??
                  qualification?.captainPresent;

        const captainName = captainNameOf(entry) || captain?.name || '';

        const settled =
            payment.isFullySettled ?? payment.isFullyPaid ?? false;

        const qualificationStatus = qualification?.status;
        const exclusionReason =
            entry.exclusionReason || qualification?.reason || '';

        return (
            <article
                className="attendance-entry-card"
                key={registrationId}
            >
                <div className="attendance-entry-header">
                    <div>
                        <span>{entry.entryType}</span>

                        <h3>
                            {entry.entryType === 'Team'
                                ? entry.teamName
                                : members[0]?.name}
                        </h3>

                        <small>
                            Registration ID: {registrationId}
                        </small>

                        {captainName && (
                            <small className="attendance-entry-captain">
                                Captain: {captainName}
                                {captainPresent === true
                                    ? ' (present)'
                                    : captainPresent === false
                                      ? ' (not present)'
                                      : ''}
                            </small>
                        )}
                    </div>

                    <div className="attendance-payment">
                        <span>Invoice</span>

                        <strong className={settled ? 'paid' : 'unpaid'}>
                            {payment.status || 'Unavailable'}
                        </strong>

                        {payment.amountDue !== undefined && (
                            <small>
                                Amount due: {formatMoney(payment.amountDue)}
                            </small>
                        )}

                        {payment.amountPaid !== undefined && (
                            <small>
                                Amount paid: {formatMoney(payment.amountPaid)}
                            </small>
                        )}

                        {payment.verifiedAmount !== undefined && (
                            <small>
                                Verified amount:{' '}
                                {formatMoney(payment.verifiedAmount)}
                            </small>
                        )}

                        <small>
                            Balance: {formatMoney(payment.balanceDue)}
                        </small>

                        {payment.settlementReason && (
                            <small className="attendance-settlement-reason">
                                {payment.settlementReason}
                            </small>
                        )}
                    </div>
                </div>

                <div className="attendance-entry-counts">
                    <div>
                        <span>Submitted roster</span>
                        <strong>{rosterSize}</strong>
                    </div>

                    <div>
                        <span>Present</span>
                        <strong>
                            {presentCount}
                            {requiredPresentCount !== undefined &&
                            requiredPresentCount !== null
                                ? ` / ${requiredPresentCount} required`
                                : ''}
                        </strong>
                    </div>

                    <div>
                        <span>Absent</span>
                        <strong>{absentCount}</strong>
                    </div>

                    <div>
                        <span>Pending</span>
                        <strong>{pendingCount}</strong>
                    </div>
                </div>

                {isWorkshop ? (
                    <p className="attendance-qualification notapplicable">
                        {isFinalized
                            ? presentCount > 0
                                ? 'Workshop attendance complete. ' +
                                  'Team qualification is not applicable ' +
                                  'to workshops.'
                                : 'Workshop attendance not completed. ' +
                                  'Team qualification is not applicable ' +
                                  'to workshops.'
                            : 'Team qualification is not applicable to ' +
                              'workshops; attendance is recorded per ' +
                              'participant.'}
                    </p>
                ) : qualificationStatus ? (
                    <div
                        className={`attendance-qualification ${getStatusClass(qualificationStatus)}`}
                    >
                        <strong>
                            Qualification: {qualificationStatus}
                            {qualification?.isFinal || isFinalized
                                ? ' (final)'
                                : ' (not final yet)'}
                        </strong>

                        {requiredPresentCount !== undefined &&
                            requiredPresentCount !== null && (
                                <span>
                                    {presentCount} of{' '}
                                    {requiredPresentCount} required
                                    participant(s) present
                                    {captainPresent === true
                                        ? ', including the captain.'
                                        : captainPresent === false
                                          ? '; the captain is not present.'
                                          : '.'}
                                </span>
                            )}

                        {exclusionReason && (
                            <span>{exclusionReason}</span>
                        )}
                    </div>
                ) : entry.eligibilityStatus ? (
                    <p
                        className={`attendance-qualification ${getStatusClass(entry.eligibilityStatus)}`}
                    >
                        Eligibility: {entry.eligibilityStatus}
                        {exclusionReason ? ` — ${exclusionReason}` : ''}
                    </p>
                ) : null}

                <div className="attendance-members">
                    {members.map(member =>
                        renderMember(entry, member)
                    )}
                </div>
            </article>
        );
    };

    const summary = attendance?.summary || {};
    const summaryTiles = [
        ['Entries', summary.totalEntries],
        ['Participants', summary.totalParticipants],
        ['Present', summary.present],
        ['Absent', summary.absent],
        ['Pending', attendance ? savedPendingCount : summary.pending],
        ['Unpaid Entries', summary.unpaidEntries]
    ];

    // Extra summary figures only when the server actually sends them.
    [
        ['Eligible Entries', summary.eligibleEntries ?? summary.eligible],
        ['Excluded Entries', summary.excludedEntries ?? summary.excluded],
        ['Qualified Entries', summary.qualifiedEntries ?? summary.qualified]
    ].forEach(([label, value]) => {
        if (value !== undefined && value !== null) {
            summaryTiles.push([label, value]);
        }
    });

    const schedule = attendance?.schedule || {};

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
                            onClick={handleRefresh}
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

                    {loadingEvents && events.length === 0 ? (
                        <div className="attendance-empty">
                            Loading your events...
                        </div>
                    ) : events.length === 0 && !selectedEventId ? (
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
                                    onChange={event =>
                                        handleSelectEvent(event.target.value)
                                    }
                                >
                                    {selectedEventId &&
                                        !events.some(
                                            event =>
                                                eventIdOf(event) ===
                                                selectedEventId
                                        ) && (
                                            <option value={selectedEventId}>
                                                {selectedEvent
                                                    ? `${selectedEvent.code || ''} - ${selectedEvent.title || 'Selected event'}`
                                                    : 'Selected event'}
                                                {selectedStatus
                                                    ? ` (${attendanceStatusLabel(selectedStatus)})`
                                                    : ''}
                                            </option>
                                        )}

                                    {events.map(event => {
                                        const status =
                                            eventIdOf(event) ===
                                            selectedEventId
                                                ? selectedStatus ||
                                                  attendanceStatusOf(event)
                                                : attendanceStatusOf(event);

                                        return (
                                            <option
                                                key={eventIdOf(event)}
                                                value={eventIdOf(event)}
                                            >
                                                {event.code} - {event.title}
                                                {status
                                                    ? ` (${attendanceStatusLabel(status)})`
                                                    : ''}
                                            </option>
                                        );
                                    })}
                                </select>

                                {selectedStatus && (
                                    <p className="attendance-selector-status">
                                        Attendance status:{' '}
                                        <strong>
                                            {attendanceStatusLabel(
                                                selectedStatus
                                            )}
                                        </strong>
                                        {selectedStatus === 'NotOpened' &&
                                            !canOpen &&
                                            canOpenReason
                                            ? ` — ${canOpenReason}`
                                            : ''}
                                    </p>
                                )}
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

                                    {canOpen ? (
                                        <p>
                                            Attendance can only be opened
                                            after registration closes and
                                            the event has been scheduled.
                                        </p>
                                    ) : (
                                        <p className="attendance-cannot-open">
                                            {canOpenReason ||
                                                notOpenInfo?.message ||
                                                'Attendance cannot be opened for this event yet.'}
                                        </p>
                                    )}

                                    <button
                                        type="button"
                                        onClick={handleOpenAttendance}
                                        disabled={
                                            opening ||
                                            !selectedEventId ||
                                            !canOpen
                                        }
                                        title={
                                            canOpen
                                                ? undefined
                                                : canOpenReason || undefined
                                        }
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
                                                    {attendance.eventCode ||
                                                        selectedEvent?.code}
                                                    {attendance.eventFormat ||
                                                    selectedEvent?.format
                                                        ? ` • ${attendance.eventFormat || selectedEvent?.format}`
                                                        : ''}
                                                </span>

                                                <h2>
                                                    {attendance.eventTitle ||
                                                        selectedEvent?.title}
                                                </h2>

                                                <p>{venueLabel(schedule)}</p>
                                            </div>

                                            <span
                                                className={`attendance-final-status ${
                                                    isFinalized
                                                        ? 'finalized'
                                                        : 'open'
                                                }`}
                                            >
                                                {isFinalized
                                                    ? 'Finalized'
                                                    : 'Attendance Open'}
                                            </span>
                                        </div>

                                        <div className="attendance-schedule">
                                            <div>
                                                <span>Festival Day</span>
                                                <strong>
                                                    {schedule.festivalDay
                                                        ? `Day ${schedule.festivalDay}`
                                                        : 'Not available'}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Venue</span>
                                                <strong>
                                                    {venueLabel(schedule)}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Session Start</span>
                                                <strong>
                                                    {formatDate(
                                                        schedule.sessionStart ||
                                                        schedule.start
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Session End</span>
                                                <strong>
                                                    {formatDate(
                                                        schedule.sessionEnd ||
                                                        schedule.end
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Opened By</span>
                                                <strong>
                                                    {actorName(
                                                        attendance.openedBy
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Opened At</span>
                                                <strong>
                                                    {formatDate(attendance.openedAt)}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Pending</span>
                                                <strong>
                                                    {savedPendingCount}
                                                </strong>
                                            </div>

                                            {isFinalized ? (
                                                <>
                                                    <div>
                                                        <span>Finalized By</span>
                                                        <strong>
                                                            {actorName(
                                                                attendance.finalizedBy
                                                            )}
                                                        </strong>
                                                    </div>

                                                    <div>
                                                        <span>Finalized At</span>
                                                        <strong>
                                                            {formatDate(
                                                                attendance.finalizedAt
                                                            )}
                                                        </strong>
                                                    </div>
                                                </>
                                            ) : (
                                                <div>
                                                    <span>Status</span>
                                                    <strong>
                                                        {canEdit
                                                            ? 'Open for marking'
                                                            : 'Locked for editing'}
                                                    </strong>
                                                </div>
                                            )}
                                        </div>

                                        {!isFinalized && !canEdit && (
                                            <p className="attendance-locked-note">
                                                {canEditReason ||
                                                    'This attendance record cannot be edited.'}
                                            </p>
                                        )}
                                    </section>

                                    <section className="attendance-summary">
                                        <h2>Attendance Summary</h2>

                                        <div className="attendance-summary-grid">
                                            {summaryTiles.map(([label, value]) => (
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
                                                {(attendance.entries || []).length} entries
                                            </span>
                                        </div>

                                        {(attendance.entries || []).length === 0 ? (
                                            <div className="attendance-empty">
                                                No confirmed entries were
                                                recorded for this event.
                                            </div>
                                        ) : (
                                            attendance.entries.map(renderEntry)
                                        )}
                                    </section>

                                    {isFinalized ? (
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
                                                Finalized by: {actorName(attendance.finalizedBy)}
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
                                                        !canEdit ||
                                                        !hasUnsavedChanges
                                                    }
                                                    title={
                                                        !canEdit
                                                            ? canEditReason ||
                                                              undefined
                                                            : undefined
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
                                                        Boolean(
                                                            finalizeDisabledReason
                                                        )
                                                    }
                                                    title={
                                                        finalizeDisabledReason ||
                                                        undefined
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

                                            {finalizeDisabledReason &&
                                                !hasUnsavedChanges && (
                                                    <p className="attendance-finalize-reason">
                                                        {finalizeDisabledReason}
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
