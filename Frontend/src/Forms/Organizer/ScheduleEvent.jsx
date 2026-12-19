
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    getSchedulingOptions,
    getEventSchedule,
    getEvaluationProgress,
    scheduleEvent
} from '../../Services/OrganizerApi/organizerService';

import './ScheduleEvent.css';

const getPKTTime = (date) => {
    if (!date) return '';

    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Karachi',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(new Date(date));

    const hour = parts.find(part => part.type === 'hour')?.value;
    const minute = parts.find(part => part.type === 'minute')?.value;

    return `${hour}:${minute}`;
};

function ScheduleEvent() {
    const { eventId } = useParams();

    const [schedule, setSchedule] = useState(null);
    const [venues, setVenues] = useState([]);
    const [judges, setJudges] = useState([]);

    const [festivalDay, setFestivalDay] = useState('1');
    const [venueId, setVenueId] = useState('');
    const [sessionStart, setSessionStart] = useState('09:00');
    const [sessionEnd, setSessionEnd] = useState('10:00');
    const [judgeIds, setJudgeIds] = useState([]);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');
    const [conflicts, setConflicts] = useState([]);
    const [evaluationProgress, setEvaluationProgress] = useState(null);

    const fetchSchedulingData = useCallback(async ({ silent = false } = {}) => {
        try {
            if (!silent) {
                setLoading(true);
                setConflicts([]);
            }

            const [optionsResponse, scheduleResponse] = await Promise.all([
                getSchedulingOptions(eventId),
                getEventSchedule(eventId)
            ]);

            if (!optionsResponse.success || !scheduleResponse.success) {
                throw new Error(
                    scheduleResponse.message ||
                    optionsResponse.message ||
                    'Failed to load scheduling information.'
                );
            }

            const currentSchedule = scheduleResponse.schedule;

            if (currentSchedule.format === 'Competition') {
                try {
                    const progressResponse =
                        await getEvaluationProgress(eventId);
                    setEvaluationProgress(progressResponse.progress || null);
                } catch {
                    setEvaluationProgress(null);
                }
            } else {
                setEvaluationProgress(null);
            }

            setVenues(optionsResponse.venues || []);
            setJudges(optionsResponse.judges || []);
            setSchedule(currentSchedule);

            if (currentSchedule.isScheduled) {
                setFestivalDay(String(currentSchedule.festivalDay));
                setVenueId(currentSchedule.venue?._id || '');
                setSessionStart(getPKTTime(currentSchedule.sessionStart));
                setSessionEnd(getPKTTime(currentSchedule.sessionEnd));

                setJudgeIds(
                    (currentSchedule.assignedJudges || []).map(
                        judge => judge._id
                    )
                );
            } else {
                setFestivalDay('1');
                setVenueId('');
                setSessionStart('09:00');
                setSessionEnd('10:00');
                setJudgeIds([]);
            }

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                error.message ||
                'Failed to load scheduling information.'
            );
            setMessageType('error');

        } finally {
            if (!silent) setLoading(false);
        }
    }, [eventId]);

    useEffect(() => {
        fetchSchedulingData();
    }, [fetchSchedulingData]);

    const handleJudgeChange = (judgeId) => {
        setJudgeIds(previousIds => {
            if (previousIds.includes(judgeId)) {
                return previousIds.filter(id => id !== judgeId);
            }

            return [...previousIds, judgeId];
        });
    };

    const handleSchedule = async (event) => {
        event.preventDefault();

        setMessage('');
        setConflicts([]);

        if (!schedule) {
            setMessage('Event scheduling information is unavailable.');
            setMessageType('error');
            return;
        }

        if (!venueId) {
            setMessage('Please select a venue.');
            setMessageType('error');
            return;
        }

        const selectedVenue = venues.find(venue => venue._id === venueId);
        if (
            selectedVenue &&
            schedule.requiredVenueSeats &&
            selectedVenue.capacity < schedule.requiredVenueSeats
        ) {
            setMessage(
                `This event requires ${schedule.requiredVenueSeats} seats, but ${selectedVenue.code} has only ${selectedVenue.capacity}.`
            );
            setMessageType('error');
            return;
        }

        if (sessionEnd <= sessionStart) {
            setMessage('Session end time must be after start time.');
            setMessageType('error');
            return;
        }

        if (
            schedule.format === 'Competition' &&
            judgeIds.length !== 3
        ) {
            setMessage('Please select exactly three judges.');
            setMessageType('error');
            return;
        }

        if (
            schedule.format === 'Workshop' &&
            judgeIds.length > 0
        ) {
            setMessage('Workshops do not require judges.');
            setMessageType('error');
            return;
        }

        try {
            setSaving(true);

            const response = await scheduleEvent(eventId, {
                festivalDay: Number(festivalDay),
                venueId,
                sessionStart,
                sessionEnd,
                expectedScheduleVersion: schedule.scheduleVersion,
                judgeIds
            });

            if (response.success) {
                setMessage(
                    response.message ||
                    'Event scheduled successfully.'
                );
                setMessageType('success');

                await fetchSchedulingData();

            } else {
                setMessage(
                    response.message ||
                    'Failed to schedule event.'
                );
                setMessageType('error');
            }

        } catch (error) {
            const errorData = error.response?.data;

            setMessage(
                errorData?.message ||
                'Failed to schedule event.'
            );
            setMessageType('error');

            setConflicts(errorData?.conflicts || []);

            // Stale version or conflict: reload the allocation that
            // remains in force so the form shows current truth.
            if (error.response?.status === 409) {
                await fetchSchedulingData({ silent: true });
                setConflicts(errorData?.conflicts || []);
            }

        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <>
                <Navbar />

                <main className="schedule-event-page">
                    <p className="schedule-loading">
                        Loading scheduling information...
                    </p>
                </main>

                <Footer />
            </>
        );
    }

    return (
        <>
            <Navbar />

            <main className="schedule-event-page">

                <section className="schedule-event-header">
                    <div>
                        <span className="schedule-event-label">
                            ORGANIZER PORTAL
                        </span>

                        <h1>
                            {schedule?.isScheduled
                                ? 'Reschedule Event'
                                : 'Schedule Event'}
                        </h1>

                        <p>
                            Assign a festival day, venue and session
                            to your event.
                        </p>
                    </div>

                    <Link
                        to="/organizer/events"
                        className="schedule-back-button"
                    >
                        ← Back to Events
                    </Link>
                </section>

                {message && (
                    <div className={`schedule-message ${messageType}`}>
                        {message}
                    </div>
                )}

                {conflicts.length > 0 && (
                    <section className="schedule-conflicts">
                        <h3>Scheduling Conflicts</h3>

                        <p>
                            The requested allocation conflicts with
                            these existing events:
                        </p>

                        {conflicts.map(conflict => (
                            <div
                                className="schedule-conflict-item"
                                key={conflict.eventId}
                            >
                                <strong>
                                    {conflict.eventCode} — {conflict.eventTitle}
                                </strong>

                                <p>
                                    Festival Day {conflict.festivalDay}
                                </p>

                                <p>
                                    Conflict type:{' '}
                                    {conflict.conflictTypes.join(', ')}
                                </p>

                                {(conflict.affectedRecords || []).map((record, index) => (
                                    <p key={index}>
                                        Affected:{' '}
                                        {record.type === 'Venue' &&
                                            `venue ${record.venue.code} — ${record.venue.name}`}
                                        {record.type === 'Judge' &&
                                            `judge ${record.judge.name}`}
                                        {record.type === 'Participant' &&
                                            `${record.affectedEntryCount} of your confirmed entr${record.affectedEntryCount === 1 ? 'y' : 'ies'} (${record.entryIds.join(', ')})`}
                                    </p>
                                ))}

                                <p>
                                    Start:{' '}
                                    {new Date(
                                        conflict.sessionStart
                                    ).toLocaleTimeString('en-PK', {
                                        timeZone: 'Asia/Karachi',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        hour12: false
                                    })}
                                    {' — '}
                                    End:{' '}
                                    {new Date(
                                        conflict.sessionEnd
                                    ).toLocaleTimeString('en-PK', {
                                        timeZone: 'Asia/Karachi',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        hour12: false
                                    })}
                                </p>
                            </div>
                        ))}
                    </section>
                )}

                {schedule && (
                    <section className="schedule-event-card">

                        <div className="schedule-event-details">
                            <h2>{schedule.eventTitle}</h2>

                            <p>
                                <strong>Event Code:</strong>{' '}
                                {schedule.eventCode}
                            </p>

                            <p>
                                <strong>Format:</strong>{' '}
                                {schedule.format}
                            </p>

                            <p>
                                <strong>Current Status:</strong>{' '}
                                {schedule.isCancelled
                                    ? 'Cancelled'
                                    : schedule.isScheduled
                                        ? 'Scheduled'
                                        : 'Unscheduled'}
                            </p>

                            <p>
                                <strong>Advertised capacity:</strong>{' '}
                                {schedule.capacity} {schedule.capacityUnit || ''}
                                {' '}— requires{' '}
                                <strong>{schedule.requiredVenueSeats} venue seats</strong>
                                {schedule.format === 'Competition'
                                    ? ' (4 per team)'
                                    : ' (1 per place)'}
                            </p>

                            {schedule.isScheduled && (
                                <p>
                                    <strong>Current allocation:</strong>{' '}
                                    Day {schedule.festivalDay},{' '}
                                    {schedule.venue?.code} — {schedule.venue?.name},{' '}
                                    {getPKTTime(schedule.sessionStart)}–
                                    {getPKTTime(schedule.sessionEnd)} PKT
                                    {' '}(version {schedule.scheduleVersion})
                                </p>
                            )}

                            {schedule.canSchedule === false && (
                                <p className="schedule-hint">
                                    {schedule.cannotScheduleReason}
                                </p>
                            )}

                            {evaluationProgress && (
                                <p>
                                    <strong>Evaluation progress:</strong>{' '}
                                    {evaluationProgress.submittedSubmissions}
                                    {' '}of{' '}
                                    {evaluationProgress.expectedSubmissions}
                                    {' '}judge submissions received
                                    {evaluationProgress.assignmentsFixed
                                        ? ' · judge assignments are fixed'
                                        : ''}
                                    {evaluationProgress.readyForPublication
                                        ? ' · ready for results publication'
                                        : ''}
                                    . Individual scores stay private to
                                    their judges until publication.
                                </p>
                            )}
                        </div>

                        <form onSubmit={handleSchedule}>

                            <div className="schedule-form-grid">

                                <div className="schedule-form-group">
                                    <label htmlFor="festivalDay">
                                        Festival Day
                                    </label>

                                    <select
                                        id="festivalDay"
                                        value={festivalDay}
                                        onChange={event =>
                                            setFestivalDay(event.target.value)
                                        }
                                        required
                                    >
                                        <option value="1">Day 1</option>
                                        <option value="2">Day 2</option>
                                        <option value="3">Day 3</option>
                                    </select>
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="venue">
                                        Select Venue
                                    </label>

                                    <select
                                        id="venue"
                                        value={venueId}
                                        onChange={event =>
                                            setVenueId(event.target.value)
                                        }
                                        required
                                    >
                                        <option value="">
                                            Select a venue
                                        </option>

                                        {venues.map(venue => (
                                            <option
                                                key={venue._id}
                                                value={venue._id}
                                            >
                                                {venue.code} - {venue.name}
                                                {' '}({venue.capacity} seats)
                                                {schedule.requiredVenueSeats &&
                                                    venue.capacity < schedule.requiredVenueSeats
                                                    ? ` — too small, needs ${schedule.requiredVenueSeats}`
                                                    : ''}
                                            </option>
                                        ))}
                                    </select>

                                    {venues.length === 0 && (
                                        <span className="schedule-hint">
                                            No venues are available.
                                        </span>
                                    )}

                                    {venueId && schedule.requiredVenueSeats &&
                                        venues.find(venue => venue._id === venueId)?.capacity <
                                            schedule.requiredVenueSeats && (
                                        <span className="schedule-hint">
                                            Selected venue is too small: this event
                                            requires {schedule.requiredVenueSeats} seats.
                                        </span>
                                    )}
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="sessionStart">
                                        Session Start (PKT)
                                    </label>

                                    <select
                                        id="sessionStart"
                                        value={sessionStart}
                                        onChange={event =>
                                            setSessionStart(event.target.value)
                                        }
                                        required
                                    >
                                        {Array.from(
                                            { length: 19 },
                                            (_, index) => {
                                                const totalMinutes =
                                                    9 * 60 + index * 30;

                                                const hours = Math.floor(
                                                    totalMinutes / 60
                                                );

                                                const minutes =
                                                    totalMinutes % 60;

                                                const time =
                                                    `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

                                                return (
                                                    <option
                                                        key={time}
                                                        value={time}
                                                    >
                                                        {time}
                                                    </option>
                                                );
                                            }
                                        )}
                                    </select>
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="sessionEnd">
                                        Session End (PKT)
                                    </label>

                                    <select
                                        id="sessionEnd"
                                        value={sessionEnd}
                                        onChange={event =>
                                            setSessionEnd(event.target.value)
                                        }
                                        required
                                    >
                                        {Array.from(
                                            { length: 19 },
                                            (_, index) => {
                                                const totalMinutes =
                                                    9 * 60 + index * 30;

                                                const hours = Math.floor(
                                                    totalMinutes / 60
                                                );

                                                const minutes =
                                                    totalMinutes % 60;

                                                const time =
                                                    `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

                                                return (
                                                    <option
                                                        key={time}
                                                        value={time}
                                                    >
                                                        {time}
                                                    </option>
                                                );
                                            }
                                        )}
                                    </select>
                                </div>

                            </div>

                            {schedule.format === 'Competition' && (
                                <div className="schedule-judges-section">
                                    <h3>Assign Three Judges</h3>

                                    <p>
                                        Select exactly three different judges
                                        for this competition.
                                    </p>

                                    <div className="schedule-judges-list">

                                        {judges.map(judge => (
                                            <label
                                                className="schedule-judge-option"
                                                key={judge._id}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={judgeIds.includes(
                                                        judge._id
                                                    )}
                                                    onChange={() =>
                                                        handleJudgeChange(
                                                            judge._id
                                                        )
                                                    }
                                                    disabled={
                                                        !judgeIds.includes(
                                                            judge._id
                                                        ) &&
                                                        judgeIds.length >= 3
                                                    }
                                                />

                                                <span>
                                                    <strong>
                                                        {judge.name}
                                                    </strong>

                                                    <small>
                                                        {judge.email}
                                                    </small>
                                                </span>
                                            </label>
                                        ))}

                                    </div>

                                    <p className="schedule-hint">
                                        Selected: {judgeIds.length} / 3
                                    </p>

                                    {judges.length < 3 && (
                                        <p className="schedule-hint">
                                            At least three registered judges
                                            are required.
                                        </p>
                                    )}
                                </div>
                            )}

                            {schedule.format === 'Workshop' && (
                                <p className="schedule-workshop-note">
                                    Workshops do not require judge assignments.
                                </p>
                            )}

                            <div className="schedule-form-actions">

                                <button
                                    type="submit"
                                    className="schedule-submit-button"
                                    disabled={
                                        saving ||
                                        schedule.canSchedule === false ||
                                        venues.length === 0 ||
                                        (venueId && schedule.requiredVenueSeats &&
                                            venues.find(venue => venue._id === venueId)?.capacity <
                                                schedule.requiredVenueSeats) ||
                                        (
                                            schedule.format === 'Competition' &&
                                            judges.length < 3
                                        )
                                    }
                                >
                                    {saving
                                        ? 'Saving...'
                                        : schedule.isScheduled
                                            ? 'Update Schedule'
                                            : 'Schedule Event'}
                                </button>

                                <button
                                    type="button"
                                    className="schedule-refresh-button"
                                    onClick={fetchSchedulingData}
                                    disabled={saving}
                                >
                                    Refresh Schedule
                                </button>

                            </div>

                        </form>

                    </section>
                )}

                <div className="schedule-event-footer-link">
                    <Link to="/organizer">
                        ← Back to Organizer Dashboard
                    </Link>
                </div>

            </main>

            <Footer />
        </>
    );
}

export default ScheduleEvent;
