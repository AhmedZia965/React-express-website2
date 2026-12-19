
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    getMyRegistrations,
    getPublicFestival
} from '../../Services/ParticipantApi/participantService';

import './MySchedule.css';

const sortBySession = (a, b) => {
    const dayDifference = (a.event?.festivalDay ?? 99) -
        (b.event?.festivalDay ?? 99);

    if (dayDifference !== 0) {
        return dayDifference;
    }

    return (a.event?.sessionStart || '').localeCompare(
        b.event?.sessionStart || ''
    );
};

const formatTime = (time) => {
    if (!time) return 'Not available';

    const [hours, minutes] = time.split(':');
    const hour = Number(hours);
    const period = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 || 12;

    return `${displayHour}:${minutes} ${period}`;
};

const getFestivalDate = (startDate, festivalDay) => {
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

function MySchedule() {
    const [registrations, setRegistrations] = useState([]);
    const [festivalStartDate, setFestivalStartDate] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const fetchSchedule = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            const [registrationResponse, festivalResponse] =
                await Promise.all([
                    getMyRegistrations(),
                    getPublicFestival()
                ]);

            setRegistrations(registrationResponse.registrations || []);
            setFestivalStartDate(
                festivalResponse.festival?.startDate || ''
            );

        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your schedule.'
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchSchedule();
    }, [fetchSchedule]);

    const confirmed = registrations
        .filter((registration) => registration.status === 'Confirmed')
        .filter((registration) => registration.event?.isScheduled)
        .sort(sortBySession);

    const unscheduled = registrations
        .filter((registration) => registration.status === 'Confirmed')
        .filter((registration) => !registration.event?.isScheduled);

    const waiting = registrations
        .filter((registration) => registration.status === 'Waiting');

    const renderRegistration = (registration, type) => {
        const event = registration.event;

        return (
            <article
                className="participant-schedule-card"
                key={registration._id}
            >
                <div className="participant-schedule-card-main">
                    <div>
                        <span className="participant-schedule-event-code">
                            {event?.code || 'Event'}
                        </span>

                        <h3>
                            {event?.title || 'Event details unavailable'}
                        </h3>

                        <p>
                            {event?.format || registration.entryType}
                            {registration.entryType === 'Team' &&
                                registration.teamName
                                ? ` • ${registration.teamName}`
                                : ''}
                        </p>
                    </div>

                    <span className={`participant-schedule-status ${type}`}>
                        {type === 'confirmed'
                            ? 'Confirmed'
                            : type === 'waiting'
                                ? 'Waiting List'
                                : 'Unscheduled'}
                    </span>
                </div>

                {type === 'confirmed' && (
                    <div className="participant-schedule-details">
                        <div>
                            <span>Festival Day</span>
                            <strong>
                                Day {event.festivalDay}
                            </strong>
                        </div>

                        <div>
                            <span>Date</span>
                            <strong>
                                {getFestivalDate(
                                    festivalStartDate,
                                    event.festivalDay
                                )}
                            </strong>
                        </div>

                        <div>
                            <span>Venue</span>
                            <strong>
                                {event.venue?.name || 'Venue unavailable'}
                                {event.venue?.code
                                    ? ` (${event.venue.code})`
                                    : ''}
                            </strong>
                        </div>

                        <div>
                            <span>Session</span>
                            <strong>
                                {formatTime(event.sessionStart)} - {formatTime(event.sessionEnd)}
                            </strong>
                        </div>
                    </div>
                )}

                {type === 'unscheduled' && (
                    <p className="participant-schedule-note">
                        Your registration is confirmed. The event has not
                        yet been allocated a session.
                    </p>
                )}

                {type === 'waiting' && (
                    <p className="participant-schedule-note">
                        You are currently on this event's waiting list.
                    </p>
                )}

                {event?._id && (
                    <Link to={`/events/${event._id}`}>
                        View Event
                    </Link>
                )}
            </article>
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

                    <Link to="/participant">
                        Back to Dashboard
                    </Link>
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
                        <section className="participant-schedule-section">
                            <h2>Confirmed Sessions</h2>

                            <p>
                                Your allocated festival sessions,
                                ordered by day and start time.
                            </p>

                            {confirmed.length > 0 ? (
                                confirmed.map((registration) =>
                                    renderRegistration(registration, 'confirmed')
                                )
                            ) : (
                                <p className="participant-schedule-empty">
                                    You have no scheduled confirmed sessions.
                                </p>
                            )}
                        </section>

                        <section className="participant-schedule-section">
                            <h2>Unscheduled Commitments</h2>

                            <p>
                                Confirmed registrations awaiting a
                                published session allocation.
                            </p>

                            {unscheduled.length > 0 ? (
                                unscheduled.map((registration) =>
                                    renderRegistration(registration, 'unscheduled')
                                )
                            ) : (
                                <p className="participant-schedule-empty">
                                    You have no unscheduled commitments.
                                </p>
                            )}
                        </section>

                        <section className="participant-schedule-section">
                            <h2>Waiting List</h2>

                            <p>
                                Events for which you are currently waiting
                                for an available place.
                            </p>

                            {waiting.length > 0 ? (
                                waiting.map((registration) =>
                                    renderRegistration(registration, 'waiting')
                                )
                            ) : (
                                <p className="participant-schedule-empty">
                                    You have no waiting-list entries.
                                </p>
                            )}
                        </section>
                    </>
                )}
            </main>

            <Footer />
        </>
    );
}

export default MySchedule;
