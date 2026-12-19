import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';
import {
    extractServerMessage,
    getMyRegistrations,
    getMyResults,
    getPublicFestival,
    getRegistrationAppeal,
    submitAppeal
} from '../../Services/ParticipantApi/participantService';

import './MySchedule.css';

const normalize = (value) =>
    String(value || '').toLowerCase().replace(/[^a-z]/g, '');

// Published scores arrive as two-decimal strings; show them as published.
const formatResultScore = (value) => {
    if (value === null || value === undefined || value === '') return '—';

    return typeof value === 'number' ? value.toFixed(2) : String(value);
};

// A participant result carries its competition either nested
// (event / competition) or as flat fields; accept both shapes.
const resultCompetitionOf = (result) =>
    result?.event || result?.competition || {};

const resultEventIdOf = (result) => {
    const competition = resultCompetitionOf(result);
    const eventId =
        competition._id ||
        competition.id ||
        result?.eventId ||
        result?.competitionId;

    return typeof eventId === 'string' ? eventId : '';
};

const OTHER_STATUSES = [
    'withdrawn',
    'cancelled',
    'canceled',
    'rejected',
    'declined',
    'removed',
    'expired'
];

const isCancelledEvent = (registration) => {
    const event = registration?.event || {};

    return Boolean(
        event.isCancelled ||
        normalize(event.scheduleStatus) === 'cancelled' ||
        normalize(event.scheduleStatus) === 'canceled' ||
        normalize(event.state) === 'cancelled' ||
        normalize(event.state) === 'canceled'
    );
};

const isOtherEntry = (registration) =>
    OTHER_STATUSES.includes(normalize(registration?.status)) ||
    isCancelledEvent(registration);

const isScheduled = (registration) => {
    const event = registration?.event || {};

    if (typeof event.isScheduled === 'boolean') {
        return event.isScheduled;
    }

    return Boolean(
        event.sessionStart ||
        event.sessionStartTime ||
        normalize(event.scheduleStatus) === 'scheduled'
    );
};

// Category for a registration when the server did not group it for us
// (older response shape), or to place entries missing from the groups.
const deriveCategory = (registration) => {
    if (isOtherEntry(registration)) {
        return 'other';
    }

    const category = normalize(
        registration?.scheduleCategory || registration?.category
    );

    if (category.includes('waiting')) {
        return 'waiting';
    }

    if (category.includes('unscheduled')) {
        return 'unscheduled';
    }

    if (
        category.includes('other') ||
        category.includes('cancel') ||
        category.includes('withdraw')
    ) {
        return 'other';
    }

    if (category.includes('confirmed') || category.includes('scheduled')) {
        return isScheduled(registration) ? 'confirmed' : 'unscheduled';
    }

    const status = normalize(registration?.status);

    if (status === 'waiting') {
        return 'waiting';
    }

    if (status === 'confirmed') {
        return isScheduled(registration) ? 'confirmed' : 'unscheduled';
    }

    return 'other';
};

const registrationKey = (registration) =>
    registration?._id ||
    registration?.id ||
    registration?.registrationId ||
    [
        registration?.event?._id || registration?.event?.code || 'event',
        registration?.status || '',
        registration?.teamName || ''
    ].join('-');

// "HH:MM" (already PKT) -> minutes since midnight, or null.
const timeToMinutes = (value) => {
    const match = /^(\d{1,2}):(\d{2})/.exec(String(value || '').trim());

    if (!match) return null;

    return Number(match[1]) * 60 + Number(match[2]);
};

const isDateTime = (value) =>
    typeof value === 'string' && value.includes('T') &&
    !Number.isNaN(new Date(value).getTime());

// Minutes since midnight in Asia/Karachi for a datetime, or null.
const dateTimeToPktMinutes = (value) => {
    if (!isDateTime(value)) return null;

    const parts = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: 'Asia/Karachi'
    }).formatToParts(new Date(value));

    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(
        parts.find((part) => part.type === 'minute')?.value
    );

    if (Number.isNaN(hour) || Number.isNaN(minute)) return null;

    return hour * 60 + minute;
};

const sessionStartMinutes = (registration) => {
    const event = registration?.event || {};

    return (
        timeToMinutes(event.sessionStartTime) ??
        timeToMinutes(event.sessionStart) ??
        dateTimeToPktMinutes(event.sessionStart)
    );
};

// Confirmed sessions in chronological order: by actual datetime when both
// sides have one, otherwise festival day then PKT start time.
const sortBySession = (a, b) => {
    const aStart = a.event?.sessionStart;
    const bStart = b.event?.sessionStart;

    if (isDateTime(aStart) && isDateTime(bStart)) {
        const difference = new Date(aStart) - new Date(bStart);

        if (difference !== 0) return difference;
    }

    const dayDifference = (a.event?.festivalDay ?? 99) -
        (b.event?.festivalDay ?? 99);

    if (dayDifference !== 0) {
        return dayDifference;
    }

    return (sessionStartMinutes(a) ?? 24 * 60) -
        (sessionStartMinutes(b) ?? 24 * 60);
};

const queuePositionOf = (registration) => {
    const position =
        registration?.queuePosition ??
        registration?.waitingPosition ??
        registration?.position ??
        registration?.queue?.position;

    return position === null || position === undefined || position === ''
        ? null
        : position;
};

const sortWaiting = (a, b) => {
    const aPosition = Number(queuePositionOf(a));
    const bPosition = Number(queuePositionOf(b));
    const aRank = Number.isNaN(aPosition) || queuePositionOf(a) === null
        ? Number.MAX_SAFE_INTEGER
        : aPosition;
    const bRank = Number.isNaN(bPosition) || queuePositionOf(b) === null
        ? Number.MAX_SAFE_INTEGER
        : bPosition;

    if (aRank !== bRank) return aRank - bRank;

    return String(a.event?.closingTime || '').localeCompare(
        String(b.event?.closingTime || '')
    );
};

// Consistent time display for both shapes the API may send:
// "HH:MM" PKT strings (sessionStartTime/sessionEndTime, or older
// sessionStart/sessionEnd) and full datetimes (sessionStart/sessionEnd).
const formatTime = (timeValue, dateTimeValue) => {
    const minutes =
        timeToMinutes(timeValue) ??
        timeToMinutes(dateTimeValue) ??
        dateTimeToPktMinutes(dateTimeValue) ??
        dateTimeToPktMinutes(timeValue);

    if (minutes === null) return 'Not available';

    const hour = Math.floor(minutes / 60) % 24;
    const minute = minutes % 60;
    const period = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 || 12;

    return `${displayHour}:${String(minute).padStart(2, '0')} ${period}`;
};

const formatSessionRange = (event) => {
    const start = formatTime(event?.sessionStartTime, event?.sessionStart);
    const end = formatTime(event?.sessionEndTime, event?.sessionEnd);

    if (start === 'Not available' && end === 'Not available') {
        return 'Not available';
    }

    return `${start} - ${end} PKT`;
};

const formatDateTime = (value) => {
    if (!value) return 'Not available';

    if (timeToMinutes(value) !== null && !isDateTime(value)) {
        return `${formatTime(value)} PKT`;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return 'Not available';
    }

    return `${new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Karachi'
    }).format(date).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase())} PKT`;
};

const getFestivalDate = (startDate, festivalDay, sessionStart) => {
    if (isDateTime(sessionStart)) {
        return new Intl.DateTimeFormat('en-GB', {
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            timeZone: 'Asia/Karachi'
        }).format(new Date(sessionStart));
    }

    if (!startDate || !festivalDay) return 'Date unavailable';

    const date = new Date(startDate);

    if (Number.isNaN(date.getTime())) {
        return 'Date unavailable';
    }

    date.setUTCDate(date.getUTCDate() + festivalDay - 1);

    return new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
    }).format(date);
};

const venueLabel = (event) => {
    const venue = event?.venue;

    if (!venue) return 'Venue unavailable';
    if (typeof venue === 'string') return venue;

    const name = venue.name || venue.title || 'Venue unavailable';

    return venue.code ? `${name} (${venue.code})` : name;
};

const divisionLabel = (registration, userDivision) => {
    const event = registration?.event || {};
    const divisions = event.divisions || registration?.divisions;

    return (
        registration?.division ||
        registration?.participantDivision ||
        registration?.participant?.division ||
        registration?.team?.division ||
        event.division ||
        (Array.isArray(divisions) && divisions.length > 0
            ? divisions.join(', ')
            : '') ||
        userDivision ||
        'Not available'
    );
};

// Attendance outcome attached to a registration once attendance has been
// opened for its event (registration.attendance), with fallbacks to the
// event-level flags so older payloads still lock withdrawal correctly.
const attendanceOf = (registration) =>
    registration?.attendance || null;

const attendanceOpened = (registration) => {
    const event = registration?.event || {};

    return Boolean(
        attendanceOf(registration) ||
        event.attendanceOpened ||
        event.attendanceFinalized ||
        normalize(event.attendanceStatus) === 'open' ||
        normalize(event.attendanceStatus) === 'finalized'
    );
};

const renderAttendanceOutcome = (registration) => {
    const attendance = attendanceOf(registration);

    if (!attendance) return null;

    const event = registration.event || {};
    const qualification = attendance.qualification || {};
    const isFinalized = Boolean(attendance.isFinalized);
    const ownStatus = attendance.ownStatus || 'Pending';
    const entryType = attendance.entryType || registration.entryType;
    const teamName =
        attendance.teamName ||
        registration.teamName ||
        registration.team?.teamName ||
        registration.team?.name;
    const isWorkshop =
        event.format === 'Workshop' ||
        normalize(qualification.status) === 'notapplicable';
    const isTeam = entryType === 'Team' || Boolean(teamName);

    const presentCount =
        attendance.presentCount ?? qualification.presentCount;
    const requiredPresentCount =
        attendance.requiredPresentCount ??
        qualification.requiredPresentCount;
    const rosterSize =
        attendance.submittedRosterSize ??
        qualification.submittedRosterSize;
    const captainPresent =
        attendance.captainPresent ?? qualification.captainPresent;
    const qualificationStatus =
        qualification.status || attendance.eligibilityStatus || '';
    const exclusionReason =
        attendance.exclusionReason || qualification.reason || '';
    const schedule = attendance.schedule || null;

    return (
        <div className="participant-schedule-attendance">
            <div className="participant-schedule-attendance-header">
                <h4>Attendance</h4>

                <span
                    className={`participant-schedule-attendance-badge ${
                        isFinalized ? 'finalized' : 'open'
                    }`}
                >
                    {isFinalized
                        ? 'Attendance Finalized'
                        : 'Attendance Open'}
                </span>

                <span
                    className={`participant-schedule-attendance-badge ${normalize(ownStatus)}`}
                >
                    You: {ownStatus}
                </span>

                {attendance.isCaptain && (
                    <span className="participant-schedule-attendance-badge captain">
                        Captain
                    </span>
                )}
            </div>

            {isTeam && teamName && (
                <p>
                    Team: <strong>{teamName}</strong>
                </p>
            )}

            {isWorkshop ? (
                <p>
                    {isFinalized
                        ? normalize(ownStatus) === 'present'
                            ? 'Workshop attendance complete.'
                            : 'Workshop attendance not completed.'
                        : 'Your workshop attendance will be confirmed ' +
                          'when attendance is finalized.'}{' '}
                    Team qualification is not applicable to workshops.
                </p>
            ) : (
                <>
                    {qualificationStatus && (
                        <p>
                            Qualification:{' '}
                            <strong>{qualificationStatus}</strong>
                            {qualification.isFinal || isFinalized
                                ? ' (final)'
                                : ' (not final until attendance is finalized)'}
                        </p>
                    )}

                    {(presentCount !== undefined &&
                        presentCount !== null) ||
                    (requiredPresentCount !== undefined &&
                        requiredPresentCount !== null) ? (
                        <p>
                            Present: {presentCount ?? 'Not available'}
                            {requiredPresentCount !== undefined &&
                            requiredPresentCount !== null
                                ? ` / ${requiredPresentCount} required`
                                : ''}
                            {rosterSize !== undefined &&
                            rosterSize !== null
                                ? ` (submitted roster: ${rosterSize})`
                                : ''}
                            {captainPresent === true
                                ? ' • Captain present'
                                : captainPresent === false
                                  ? ' • Captain not present'
                                  : ''}
                        </p>
                    ) : null}

                    {exclusionReason && (
                        <p className="participant-schedule-attendance-reason">
                            {exclusionReason}
                        </p>
                    )}
                </>
            )}

            {schedule &&
                (schedule.festivalDay ||
                    schedule.venueName ||
                    schedule.venue ||
                    schedule.sessionStart) && (
                    <p>
                        {schedule.festivalDay
                            ? `Day ${schedule.festivalDay}`
                            : ''}
                        {schedule.venueName || schedule.venue
                            ? ` • ${venueLabel({ venue: schedule.venue || { name: schedule.venueName, code: schedule.venueCode } })}`
                            : ''}
                        {schedule.sessionStart
                            ? ` • ${formatSessionRange(schedule)}`
                            : ''}
                    </p>
                )}

            {(attendance.openedAt || attendance.finalizedAt) && (
                <p className="participant-schedule-attendance-times">
                    {attendance.openedAt
                        ? `Opened: ${formatDateTime(attendance.openedAt)}`
                        : ''}
                    {attendance.openedAt && attendance.finalizedAt
                        ? ' • '
                        : ''}
                    {attendance.finalizedAt
                        ? `Finalized: ${formatDateTime(attendance.finalizedAt)}`
                        : ''}
                </p>
            )}
        </div>
    );
};

// A result can be appealed only when the team was actually ranked;
// excluded teams keep showing their exclusion reason instead.
const isRankedResult = (result) =>
    result?.rank !== null &&
    result?.rank !== undefined &&
    normalize(result?.status) !== 'excluded' &&
    normalize(result?.eligibilityStatus) !== 'excluded' &&
    !result?.exclusionReason;

const criterionLabel = (criterion) => {
    const value = String(criterion || '').trim();

    return value
        ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()
        : 'Not available';
};

// Same Zod + react-hook-form pattern as the other participant forms.
const appealSchema = z.object({
    criterion: z.enum(['design', 'execution', 'impact'], {
        message: 'Please select the criterion you are appealing.'
    }),
    grounds: z.string()
        .trim()
        .min(10, 'Grounds must be at least 10 characters.')
        .max(1000, 'Grounds cannot exceed 1000 characters.')
});

function AppealForm({ submitting, onSubmit }) {
    const {
        register,
        handleSubmit,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(appealSchema),
        defaultValues: { criterion: '', grounds: '' }
    });

    return (
        <form
            className="participant-appeal-form"
            onSubmit={handleSubmit(onSubmit)}
        >
            <label>
                Criterion
                <select {...register('criterion')}>
                    <option value="">Select a criterion</option>
                    <option value="design">Design</option>
                    <option value="execution">Execution</option>
                    <option value="impact">Impact</option>
                </select>
                {errors.criterion && (
                    <span className="participant-appeal-field-error">
                        {errors.criterion.message}
                    </span>
                )}
            </label>

            <label>
                Grounds for appeal
                <textarea
                    rows="4"
                    maxLength="1000"
                    placeholder={
                        'Explain why this criterion average should ' +
                        'be reviewed (10-1000 characters).'
                    }
                    {...register('grounds')}
                />
                {errors.grounds && (
                    <span className="participant-appeal-field-error">
                        {errors.grounds.message}
                    </span>
                )}
            </label>

            <p className="participant-appeal-note">
                Your team may submit one appeal for this result. Only the
                recorded captain can submit it, and it cannot be changed
                once submitted.
            </p>

            <button type="submit" disabled={submitting}>
                {submitting ? 'Submitting appeal…' : 'Submit Appeal'}
            </button>
        </form>
    );
}

// Prefer the server's grouped schedule; fall back to deriving the groups
// from the flat registrations list (older response). Cancelled/withdrawn
// entries are never left in an active group.
const buildGroups = (data) => {
    const registrations = Array.isArray(data?.registrations)
        ? data.registrations
        : [];
    const schedule = data?.schedule || {};

    const serverGroups = {
        confirmed: schedule.confirmedSessions,
        unscheduled: schedule.unscheduledCommitments,
        waiting: schedule.waitingEntries,
        other: schedule.otherEntries
    };

    const hasServerGroups = Object.values(serverGroups).some(
        (group) => Array.isArray(group)
    );

    const groups = {
        confirmed: [],
        unscheduled: [],
        waiting: [],
        other: []
    };
    const seen = new Set();

    const add = (registration, category) => {
        if (!registration || typeof registration !== 'object') return;

        const key = registrationKey(registration);

        if (seen.has(key)) return;
        seen.add(key);

        const finalCategory =
            category !== 'other' && isOtherEntry(registration)
                ? 'other'
                : category;

        groups[finalCategory].push(registration);
    };

    if (hasServerGroups) {
        Object.entries(serverGroups).forEach(([category, group]) => {
            (Array.isArray(group) ? group : []).forEach((registration) =>
                add(registration, category)
            );
        });

        // Anything the groups did not mention still belongs somewhere.
        registrations.forEach((registration) =>
            add(registration, deriveCategory(registration))
        );
    } else {
        registrations.forEach((registration) =>
            add(registration, deriveCategory(registration))
        );
    }

    groups.confirmed.sort(sortBySession);
    groups.waiting.sort(sortWaiting);
    groups.unscheduled.sort((a, b) =>
        String(a.event?.code || '').localeCompare(
            String(b.event?.code || '')
        )
    );

    return groups;
};

const normalizeAllowance = (data, groups) => {
    const allowance = data?.schedule?.allowance || data?.allowance || {};
    const derivedUsed = groups.confirmed.length + groups.unscheduled.length;
    const used = allowance.used ?? allowance.confirmed ?? derivedUsed;
    const limit = allowance.maximum ?? allowance.limit ?? null;
    const remaining = allowance.remaining ??
        (limit !== null ? Math.max(limit - used, 0) : null);

    return { used, limit, remaining };
};

function MySchedule() {
    const { user } = useAuth();
    const [scheduleData, setScheduleData] = useState(null);
    const [festivalStartDate, setFestivalStartDate] = useState('');
    const [myResults, setMyResults] = useState([]);
    const [appealStates, setAppealStates] = useState({});
    const [appealFeedback, setAppealFeedback] = useState({});
    const [submittingAppealId, setSubmittingAppealId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // Appeal state (window, eligibility, existing appeal) for one
    // ranked registration; failures stay inside that result's card.
    const fetchAppealState = useCallback(async (registrationId) => {
        if (!registrationId) return;

        setAppealStates((previous) => ({
            ...previous,
            [registrationId]: {
                ...previous[registrationId],
                loading: true,
                error: ''
            }
        }));

        try {
            const data = await getRegistrationAppeal(registrationId);

            setAppealStates((previous) => ({
                ...previous,
                [registrationId]: { loading: false, error: '', data }
            }));
        } catch (err) {
            setAppealStates((previous) => ({
                ...previous,
                [registrationId]: {
                    loading: false,
                    error: extractServerMessage(
                        err,
                        'Unable to load the appeal status for this result.'
                    ),
                    data: previous[registrationId]?.data || null
                }
            }));
        }
    }, []);

    // Fetch appeal state only for ranked results, all in parallel and
    // without blocking the schedule itself from rendering.
    const fetchAppealStates = useCallback((results) => {
        const registrationIds = [
            ...new Set(
                (results || [])
                    .filter(isRankedResult)
                    .map((result) => result.registrationId)
                    .filter(Boolean)
            )
        ];

        registrationIds.forEach((registrationId) => {
            fetchAppealState(registrationId);
        });
    }, [fetchAppealState]);

    const handleSubmitAppeal = async (registrationId, data) => {
        setSubmittingAppealId(registrationId);
        setAppealFeedback((previous) => ({
            ...previous,
            [registrationId]: null
        }));

        try {
            const response = await submitAppeal(registrationId, {
                criterion: data.criterion,
                grounds: data.grounds.trim()
            });

            setAppealFeedback((previous) => ({
                ...previous,
                [registrationId]: {
                    type: 'success',
                    text: response?.idempotentReplay
                        ? 'This appeal was already submitted; no ' +
                          'duplicate was created.'
                        : extractServerMessage(response, '') ||
                          'Your appeal has been submitted and is ' +
                          'awaiting an admin ruling.'
                }
            }));
        } catch (err) {
            setAppealFeedback((previous) => ({
                ...previous,
                [registrationId]: {
                    type: 'error',
                    text: extractServerMessage(
                        err,
                        'Unable to submit your appeal. Please try again.'
                    )
                }
            }));
        } finally {
            setSubmittingAppealId(null);
            // Refresh the card either way so it shows the server's
            // current truth (submitted appeal, closed window, ...).
            fetchAppealState(registrationId);
        }
    };

    const fetchSchedule = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            // Results are best-effort: a failure there must never
            // take the schedule itself down with it.
            const [registrationResponse, festivalResponse, resultsResponse] =
                await Promise.all([
                    getMyRegistrations(),
                    getPublicFestival(),
                    getMyResults().catch(() => null)
                ]);

            setScheduleData(registrationResponse || {});
            setFestivalStartDate(
                festivalResponse.festival?.startDate || ''
            );
            const results = Array.isArray(resultsResponse)
                ? resultsResponse
                : resultsResponse?.results || [];

            setMyResults(results);
            fetchAppealStates(results);

        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your schedule.'
            );
        } finally {
            setLoading(false);
        }
    }, [fetchAppealStates]);

    useEffect(() => {
        fetchSchedule();
    }, [fetchSchedule]);

    const groups = buildGroups(scheduleData || {});
    const allowance = normalizeAllowance(scheduleData || {}, groups);
    const confirmed = groups.confirmed;
    const unscheduled = groups.unscheduled;
    const waiting = groups.waiting;
    const other = groups.other;

    const statusLabel = (registration, type) => {
        if (type === 'confirmed') return 'Confirmed';
        if (type === 'waiting') return 'Waiting List';
        if (type === 'unscheduled') return 'Confirmed — Unscheduled';
        if (isCancelledEvent(registration)) return 'Event Cancelled';

        return registration.status || 'Other';
    };

    const renderRegistration = (registration, type) => {
        const event = registration.event || {};
        const eventId =
            event._id ||
            event.id ||
            (typeof registration.eventId === 'string'
                ? registration.eventId
                : '');
        const teamName =
            registration.teamName ||
            registration.team?.teamName ||
            registration.team?.name;
        const queuePosition = queuePositionOf(registration);
        const reason =
            registration.withdrawalReason ||
            registration.cancellationReason ||
            event.cancellation?.reason;

        return (
            <article
                className="participant-schedule-card"
                key={registrationKey(registration)}
            >
                <div className="participant-schedule-card-main">
                    <div>
                        <span className="participant-schedule-event-code">
                            {event.code || 'Event'}
                        </span>

                        <h3>
                            {event.title || 'Event details unavailable'}
                        </h3>

                        <p>
                            {event.format || registration.entryType}
                            {registration.entryType === 'Team' && teamName
                                ? ` • ${teamName}`
                                : ''}
                        </p>
                    </div>

                    <span
                        className={
                            `participant-schedule-status ${type} ` +
                            normalize(statusLabel(registration, type))
                        }
                    >
                        {statusLabel(registration, type)}
                    </span>
                </div>

                {type === 'confirmed' && (
                    <div className="participant-schedule-details">
                        <div>
                            <span>Festival Day</span>
                            <strong>
                                {event.festivalDay
                                    ? `Day ${event.festivalDay}`
                                    : 'Not available'}
                            </strong>
                        </div>

                        <div>
                            <span>Date</span>
                            <strong>
                                {getFestivalDate(
                                    festivalStartDate,
                                    event.festivalDay,
                                    event.sessionStart
                                )}
                            </strong>
                        </div>

                        <div>
                            <span>Venue</span>
                            <strong>{venueLabel(event)}</strong>
                        </div>

                        <div>
                            <span>Session</span>
                            <strong>{formatSessionRange(event)}</strong>
                        </div>
                    </div>
                )}

                {type === 'unscheduled' && (
                    <>
                        <div className="participant-schedule-details">
                            <div>
                                <span>Registration Status</span>
                                <strong>Confirmed</strong>
                            </div>

                            <div>
                                <span>Session</span>
                                <strong>Unscheduled — not yet allocated</strong>
                            </div>

                            <div>
                                <span>Division</span>
                                <strong>
                                    {divisionLabel(registration, user?.division)}
                                </strong>
                            </div>

                            <div>
                                <span>Event Closing</span>
                                <strong>
                                    {formatDateTime(event.closingTime)}
                                </strong>
                            </div>
                        </div>

                        <p className="participant-schedule-note">
                            Your registration is confirmed. The event has
                            not yet been allocated a session, so it does
                            not appear in your confirmed sessions above.
                        </p>
                    </>
                )}

                {type === 'waiting' && (
                    <>
                        <div className="participant-schedule-details">
                            <div>
                                <span>Queue Position</span>
                                <strong>
                                    {queuePosition !== null
                                        ? `#${queuePosition}`
                                        : 'Not available'}
                                </strong>
                            </div>

                            <div>
                                <span>Division</span>
                                <strong>
                                    {divisionLabel(registration, user?.division)}
                                </strong>
                            </div>

                            <div>
                                <span>Event Closing</span>
                                <strong>
                                    {formatDateTime(event.closingTime)}
                                </strong>
                            </div>

                            <div>
                                <span>Session</span>
                                <strong>
                                    {isScheduled(registration)
                                        ? formatSessionRange(event)
                                        : 'Not yet scheduled'}
                                </strong>
                            </div>
                        </div>

                        <p className="participant-schedule-note">
                            You are on this event&apos;s waiting list — this
                            is not a confirmed place yet. You will be
                            promoted if a place becomes available before
                            the event closing time.
                        </p>
                    </>
                )}

                {type === 'other' && (
                    <>
                        <div className="participant-schedule-details">
                            <div>
                                <span>Status</span>
                                <strong>
                                    {statusLabel(registration, type)}
                                </strong>
                            </div>

                            <div>
                                <span>Division</span>
                                <strong>
                                    {divisionLabel(registration, user?.division)}
                                </strong>
                            </div>

                            <div>
                                <span>Event Closing</span>
                                <strong>
                                    {formatDateTime(event.closingTime)}
                                </strong>
                            </div>

                            {reason && (
                                <div>
                                    <span>Reason</span>
                                    <strong>{reason}</strong>
                                </div>
                            )}
                        </div>

                        <p className="participant-schedule-note">
                            This entry is not an active confirmed session.
                        </p>
                    </>
                )}

                {renderAttendanceOutcome(registration)}

                <div className="participant-schedule-card-actions">
                    {eventId && (
                        <Link to={`/events/${eventId}`}>
                            View Event
                        </Link>
                    )}

                    {type !== 'other' &&
                        (attendanceOpened(registration) ? (
                            <span className="participant-schedule-withdraw-locked">
                                Withdrawal locked — attendance has been
                                opened for this event.
                            </span>
                        ) : (
                            <Link to="/participant/withdraw-entry">
                                Withdraw Entry
                            </Link>
                        ))}
                </div>
            </article>
        );
    };

    const renderSection = (title, description, entries, type, emptyText) => (
        <section className="participant-schedule-section">
            <h2>{title} ({entries.length})</h2>

            <p>{description}</p>

            {entries.length > 0 ? (
                entries.map((registration) =>
                    renderRegistration(registration, type)
                )
            ) : (
                <p className="participant-schedule-empty">
                    {emptyText}
                </p>
            )}
        </section>
    );

    // Appeal window, the team's one appeal (if any) and, for the
    // recorded captain while the window is open, the appeal form.
    // Shown on ranked result cards only; every team member sees the
    // status and ruling, only the captain can submit.
    const renderAppealPanel = (result, eventId) => {
        const registrationId = result.registrationId;

        if (!registrationId) return null;

        const state = appealStates[registrationId];
        const feedback = appealFeedback[registrationId];
        const data = state?.data || null;
        const appeal = data?.appeal || null;
        const appealWindow = data?.appealWindow || {};
        const ruling = appeal?.ruling || null;

        const windowText = appealWindow.isOpen
            ? `Appeal window open — submit by ${formatDateTime(appealWindow.endsAt)}`
            : appealWindow.hasClosed
              ? `Appeal window closed on ${formatDateTime(appealWindow.endsAt)}`
              : appealWindow.endsAt
                ? `Appeal deadline: ${formatDateTime(appealWindow.endsAt)}`
                : 'Appeal window details are not available yet.';

        const rulingVersion =
            ruling?.publishedResultVersion ??
            appeal?.currentResultVersion ??
            null;

        return (
            <div className="participant-appeal">
                <div className="participant-appeal-header">
                    <h4>Appeal</h4>

                    {appeal ? (
                        <span
                            className={`participant-appeal-badge ${normalize(appeal.status)}`}
                        >
                            {appeal.status || 'Submitted'}
                        </span>
                    ) : (
                        data && (
                            <span
                                className={`participant-appeal-badge ${
                                    appealWindow.isOpen ? 'open' : 'closed'
                                }`}
                            >
                                {appealWindow.isOpen
                                    ? 'Window Open'
                                    : 'Window Closed'}
                            </span>
                        )
                    )}

                    {data?.isRecordedCaptain && (
                        <span className="participant-appeal-badge captain">
                            Recorded Captain
                        </span>
                    )}
                </div>

                {feedback && (
                    <p
                        className={`participant-appeal-feedback ${feedback.type}`}
                        role={feedback.type === 'error' ? 'alert' : 'status'}
                    >
                        {feedback.text}
                    </p>
                )}

                {!data && state?.loading ? (
                    <p>Loading appeal status…</p>
                ) : !data && state?.error ? (
                    <>
                        <p className="participant-appeal-feedback error" role="alert">
                            {state.error}
                        </p>
                        <button
                            type="button"
                            className="participant-appeal-retry"
                            onClick={() => fetchAppealState(registrationId)}
                        >
                            Try Again
                        </button>
                    </>
                ) : data ? (
                    <>
                        <p>
                            {windowText}
                            {appealWindow.firstPublishedAt
                                ? ` Results first published ${formatDateTime(appealWindow.firstPublishedAt)}.`
                                : ''}
                        </p>

                        {appeal ? (
                            <>
                                <p>
                                    Your team has submitted its one appeal
                                    for this result
                                    {ruling
                                        ? ' and it has been ruled on.'
                                        : '; it is awaiting an admin ruling.'}
                                </p>
                                <p>
                                    Criterion:{' '}
                                    <strong>
                                        {criterionLabel(appeal.criterion)}
                                    </strong>
                                    {appeal.disputedAverage !== null &&
                                    appeal.disputedAverage !== undefined
                                        ? ` • Disputed average: ${formatResultScore(appeal.disputedAverage)}`
                                        : ''}
                                    {appeal.submittedAt
                                        ? ` • Submitted ${formatDateTime(appeal.submittedAt)}`
                                        : ''}
                                </p>
                                {appeal.grounds && (
                                    <p className="participant-appeal-grounds">
                                        {appeal.grounds}
                                    </p>
                                )}
                                <p>
                                    Challenged published version{' '}
                                    {appeal.challengedResultVersion ?? '—'}
                                    {' • Current published version '}
                                    {appeal.currentResultVersion ?? '—'}
                                    {(appeal.currentRank ?? result.rank) !==
                                        null &&
                                    (appeal.currentRank ?? result.rank) !==
                                        undefined
                                        ? ` • Current rank ${appeal.currentRank ?? result.rank}`
                                        : ''}
                                </p>

                                {ruling && (
                                    <div className="participant-appeal-ruling">
                                        <p>
                                            Ruling:{' '}
                                            <strong>
                                                {ruling.decision}
                                            </strong>
                                            {ruling.ruledAt
                                                ? ` • Ruled ${formatDateTime(ruling.ruledAt)}`
                                                : ''}
                                        </p>
                                        {ruling.reasons && (
                                            <p className="participant-appeal-grounds">
                                                {ruling.reasons}
                                            </p>
                                        )}
                                        {ruling.certifiedScore !== null &&
                                            ruling.certifiedScore !==
                                                undefined && (
                                                <p>
                                                    Certified{' '}
                                                    {criterionLabel(
                                                        appeal.criterion
                                                    )}{' '}
                                                    score:{' '}
                                                    <strong>
                                                        {formatResultScore(
                                                            ruling.certifiedScore
                                                        )}
                                                    </strong>
                                                </p>
                                            )}
                                        <p>
                                            Reviewed version{' '}
                                            {ruling.reviewedResultVersion ??
                                                '—'}
                                            {ruling.publishedResultVersion
                                                ? ` • Published as version ${ruling.publishedResultVersion}`
                                                : ''}
                                        </p>
                                        {eventId && rulingVersion && (
                                            <Link
                                                to={`/results?eventId=${eventId}&version=${rulingVersion}`}
                                            >
                                                View Public Results (version{' '}
                                                {rulingVersion})
                                            </Link>
                                        )}
                                    </div>
                                )}
                            </>
                        ) : data.canAppeal && data.isRecordedCaptain ? (
                            <AppealForm
                                submitting={
                                    submittingAppealId === registrationId
                                }
                                onSubmit={(formData) =>
                                    handleSubmitAppeal(
                                        registrationId,
                                        formData
                                    )
                                }
                            />
                        ) : (
                            <p>
                                {data.canAppealReason ||
                                    (data.isRecordedCaptain
                                        ? 'You cannot appeal this result.'
                                        : 'Only the recorded team captain ' +
                                          'can submit an appeal for this ' +
                                          'result.')}
                            </p>
                        )}
                    </>
                ) : (
                    <p>Loading appeal status…</p>
                )}
            </div>
        );
    };

    // Own published competition results only; rendered solely when the
    // participant actually has one, so the schedule is unchanged
    // before anything is published.
    const renderMyResults = () => {
        if (myResults.length === 0) return null;

        return (
            <section className="participant-schedule-section">
                <h2>My Competition Results ({myResults.length})</h2>

                <p>
                    Your team&apos;s published rank, criterion averages and
                    total score, or the reason your team was excluded.
                </p>

                {myResults.map((result) => {
                    const competition = resultCompetitionOf(result);
                    const eventId = resultEventIdOf(result);
                    const excluded = Boolean(
                        normalize(result.status) === 'excluded' ||
                        result.exclusionReason ||
                        normalize(result.eligibilityStatus) ===
                            'excluded' ||
                        result.rank === null ||
                        result.rank === undefined
                    );
                    const publicResultsPath = eventId
                        ? `/results?eventId=${eventId}${
                              result.version
                                  ? `&version=${result.version}`
                                  : ''
                          }`
                        : '/results';

                    return (
                        <article
                            className="participant-schedule-card"
                            key={
                                result.registrationId ||
                                `${eventId}-${result.teamName || ''}`
                            }
                        >
                            <div className="participant-schedule-card-main">
                                <div>
                                    <span className="participant-schedule-event-code">
                                        {competition.code ||
                                            result.eventCode ||
                                            'Competition'}
                                    </span>

                                    <h3>
                                        {competition.title ||
                                            result.eventTitle ||
                                            result.title ||
                                            'Competition'}
                                    </h3>

                                    <p>
                                        {result.teamName || 'Your team'}
                                        {result.version
                                            ? ` • Published version ${result.version}`
                                            : ''}
                                    </p>
                                </div>

                                <span
                                    className={`participant-schedule-status ${
                                        excluded ? 'other' : 'confirmed'
                                    }`}
                                >
                                    {excluded
                                        ? 'Excluded'
                                        : `Rank ${result.rank}`}
                                </span>
                            </div>

                            {excluded ? (
                                <p className="participant-schedule-note participant-result-exclusion">
                                    {result.exclusionReason ||
                                        'Your team was excluded from the published rankings.'}
                                </p>
                            ) : (
                                <div className="participant-schedule-details participant-result-details">
                                    <div>
                                        <span>Rank</span>
                                        <strong>{result.rank}</strong>
                                    </div>

                                    <div>
                                        <span>Design Average</span>
                                        <strong>
                                            {formatResultScore(
                                                result.criterionAverages
                                                    ?.design
                                            )}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Execution Average</span>
                                        <strong>
                                            {formatResultScore(
                                                result.criterionAverages
                                                    ?.execution
                                            )}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Impact Average</span>
                                        <strong>
                                            {formatResultScore(
                                                result.criterionAverages
                                                    ?.impact
                                            )}
                                        </strong>
                                    </div>

                                    <div>
                                        <span>Total Score</span>
                                        <strong>
                                            {formatResultScore(
                                                result.totalScore
                                            )}
                                        </strong>
                                    </div>
                                </div>
                            )}

                            {!excluded &&
                                renderAppealPanel(result, eventId)}

                            <div className="participant-schedule-card-actions">
                                <Link to={publicResultsPath}>
                                    View Public Results
                                    {result.version
                                        ? ` (version ${result.version})`
                                        : ''}
                                </Link>

                                {eventId && (
                                    <Link to={`/events/${eventId}`}>
                                        View Event
                                    </Link>
                                )}
                            </div>
                        </article>
                    );
                })}
            </section>
        );
    };

    return (
        <>
            <Navbar />

            <main className="participant-schedule-page">
                <section className="participant-schedule-header">
                    <div>
                        <span className="participant-label">
                            PARTICIPANT PORTAL
                        </span>

                        <h1>My Schedule</h1>

                        <p>
                            View your confirmed festival sessions,
                            waiting-list entries and unscheduled events.
                        </p>
                    </div>

                    <div className="participant-schedule-header-actions">
                        <Link to="/participant">
                            Back to Dashboard
                        </Link>

                        <Link to="/participant/registrations">
                            My Registrations
                        </Link>

                        <Link to="/participant/withdraw-entry">
                            Withdraw Entry
                        </Link>
                    </div>
                </section>

                {loading ? (
                    <p className="participant-schedule-message">
                        Loading your schedule...
                    </p>
                ) : error ? (
                    <div className="participant-schedule-error">
                        <p>{error}</p>

                        <button type="button" onClick={fetchSchedule}>
                            Try Again
                        </button>
                    </div>
                ) : (
                    <>
                        <section
                            className="participant-schedule-allowance"
                            aria-label="Registration allowance"
                        >
                            <div>
                                <span>Confirmed Allowance Used</span>
                                <strong>
                                    {allowance.used}
                                    {allowance.limit !== null
                                        ? ` / ${allowance.limit}`
                                        : ''}
                                </strong>
                            </div>

                            <div>
                                <span>Remaining Allowance</span>
                                <strong>
                                    {allowance.remaining !== null
                                        ? allowance.remaining
                                        : 'Not available'}
                                </strong>
                            </div>

                            <div>
                                <span>Waiting List Entries</span>
                                <strong>{waiting.length}</strong>
                            </div>

                            <p>
                                Waiting-list entries do not use your
                                confirmed allowance until they are promoted.
                            </p>
                        </section>

                        {renderMyResults()}

                        {renderSection(
                            'Confirmed Sessions',
                            'Your allocated festival sessions, ordered ' +
                            'chronologically by day and start time.',
                            confirmed,
                            'confirmed',
                            'You have no scheduled confirmed sessions.'
                        )}

                        {renderSection(
                            'Unscheduled Commitments',
                            'Confirmed registrations awaiting a ' +
                            'published session allocation.',
                            unscheduled,
                            'unscheduled',
                            'You have no unscheduled commitments.'
                        )}

                        {renderSection(
                            'Waiting List',
                            'Events for which you are currently waiting ' +
                            'for an available place, with your queue ' +
                            'position in your division.',
                            waiting,
                            'waiting',
                            'You have no waiting-list entries.'
                        )}

                        {other.length > 0 && renderSection(
                            'Cancelled, Withdrawn & Other Entries',
                            'Entries that are no longer active and are ' +
                            'not part of your confirmed schedule.',
                            other,
                            'other',
                            'You have no cancelled or withdrawn entries.'
                        )}
                    </>
                )}
            </main>

            <Footer />
        </>
    );
}

export default MySchedule;
