
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';

import { useAuth } from '../../Context/AuthContext';
import { API_BASE_URL } from '../../Services/apiConfig';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import WorkshopRegistration from '../Participant/WorkshopRegistration';

import './EventDetails.css';

function EventDetails() {
    const { id } = useParams();
    const { isAuthenticated } = useAuth();

    const [event, setEvent] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    // null while checking; { published, version } once known.
    // published === null means the check itself failed, so the link
    // is shown without claiming either way.
    const [resultsState, setResultsState] = useState(null);

    useEffect(() => {
        const fetchEventDetails = async () => {
            try {
                setIsLoading(true);
                setError('');

                const token = localStorage.getItem('token');

                const config = token
                    ? {
                        headers: {
                            Authorization: `Bearer ${token}`
                        }
                    }
                    : {};

                const response = await axios.get(
                    `${API_BASE_URL}/events/${id}`,
                    config
                );

                if (response.data.success) {
                    setEvent(response.data.event);
                } else {
                    setError(response.data.message || 'Failed to load event details.');
                }

            } catch (error) {
                setError(
                    error.response?.data?.message ||
                    'Unable to load event details. Please try again.'
                );
            } finally {
                setIsLoading(false);
            }
        };

        fetchEventDetails();
    }, [id, isAuthenticated]);

    const handleRegistrationSuccess = (registration) => {
        setEvent((previousEvent) => ({
            ...previousEvent,
            myStatus: registration?.status
                ? {
                    status: registration.status,
                    queuePosition:
                        registration.queuePosition ??
                        registration.waitingPosition
                }
                : previousEvent.myStatus
        }));
    };

    const myStatus = event?.myStatus && typeof event.myStatus === 'object'
        ? event.myStatus.status
        : event?.myStatus;

    const eventFormat = event?.format;

    // Competitions only: check the public results endpoint so the
    // results link can say whether rankings are published yet.
    // A 404 simply means unpublished; any other failure leaves the
    // link in place without breaking the details page.
    useEffect(() => {
        if (eventFormat !== 'Competition') return undefined;

        let ignore = false;

        const fetchResultsState = async () => {
            try {
                const response = await axios.get(
                    `${API_BASE_URL}/events/${id}/results`
                );

                if (ignore) return;

                if (response.data.success) {
                    setResultsState({
                        eventId: id,
                        published: true,
                        version:
                            response.data.result?.currentVersion ??
                            response.data.result?.version ??
                            null
                    });
                } else {
                    setResultsState({ eventId: id, published: null, version: null });
                }
            } catch (resultsError) {
                if (ignore) return;

                setResultsState({
                    eventId: id,
                    published:
                        resultsError.response?.status === 404
                            ? false
                            : null,
                    version: null
                });
            }
        };

        fetchResultsState();

        return () => {
            ignore = true;
        };
    }, [id, eventFormat]);

    const currentResultsState =
        resultsState?.eventId === id ? resultsState : null;

    // Handles both "HH:MM" PKT strings and full datetimes.
    const formatSessionTime = (timeValue, dateTimeValue) => {
        const value = timeValue || dateTimeValue;

        if (!value) return 'Not available';

        const clockMatch = /^(\d{1,2}):(\d{2})/.exec(String(value));

        if (clockMatch && !String(value).includes('T')) {
            const hour = Number(clockMatch[1]) % 24;
            const period = hour >= 12 ? 'PM' : 'AM';

            return `${hour % 12 || 12}:${clockMatch[2]} ${period} PKT`;
        }

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) return 'Not available';

        return `${date.toLocaleTimeString('en-PK', {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
            timeZone: 'Asia/Karachi'
        })} PKT`;
    };

    return (
        <>
            <Navbar />

            <main className="event-details-page">
                <div className="event-details-container">

                    <Link to="/events" className="back-to-events">
                        ← Back to Events
                    </Link>

                    {isLoading ? (
                        <section className="event-details-empty">
                            <h1>Loading Event Details...</h1>
                            <p>Please wait while we retrieve the event.</p>
                        </section>
                    ) : error ? (
                        <section className="event-details-empty">
                            <div className="event-empty-icon">⚠️</div>
                            <h1>Event Not Available</h1>
                            <p>{error}</p>

                            <Link to="/events" className="back-events-button">
                                Browse Events
                            </Link>
                        </section>
                    ) : event ? (
                        <>
                            <section className="event-details-card">

                                <div>
                                    <span>{event.code}</span>
                                    <span>{event.format}</span>
                                    <span>{event.state}</span>
                                    <span>{event.scheduleStatus}</span>
                                </div>

                                <h1>{event.title}</h1>

                                <p>{event.description}</p>

                                <div>
                                    <h3>Event Information</h3>

                                    <p>
                                        <strong>Organizer:</strong> {event.organizer}
                                    </p>

                                    <p>
                                        <strong>Capacity:</strong> {event.capacity}{' '}
                                        {event.capacityUnit ||
                                            (event.format === 'Competition'
                                                ? 'team places'
                                                : 'participant places')}
                                    </p>

                                    <p>
                                        <strong>Remaining Places:</strong>{' '}
                                        {event.remainingPlacesLabel ||
                                            event.vacancies ||
                                            'Not available'}
                                    </p>

                                    <p>
                                        <strong>Waiting List:</strong>{' '}
                                        {event.queueSize ?? 'Not available'}
                                    </p>

                                    {isAuthenticated && (
                                        <p>
                                            <strong>My Registration Status:</strong>{' '}
                                            {myStatus || 'Not registered'}
                                        </p>
                                    )}

                                    <p>
                                        <strong>Registration Fee:</strong>{' '}
                                        {event.fee === 0 ? 'Free' : `PKR ${event.fee}`}
                                    </p>

                                    <p>
                                        <strong>Opening Time:</strong>{' '}
                                        {new Date(event.openingTime).toLocaleString('en-PK', {
                                            timeZone: 'Asia/Karachi'
                                        })}
                                    </p>

                                    <p>
                                        <strong>Closing Time:</strong>{' '}
                                        {new Date(event.closingTime).toLocaleString('en-PK', {
                                            timeZone: 'Asia/Karachi'
                                        })}
                                    </p>
                                </div>

                                <div className="event-schedule-information">
                                    <h3>Festival Schedule</h3>

                                    {event.isScheduled ? (
                                        <>
                                            <p>
                                                <strong>Festival Day:</strong>{' '}
                                                Day {event.festivalDay}
                                            </p>

                                            <p>
                                                <strong>Venue:</strong>{' '}
                                                {event.venue?.name || 'Not available'}
                                                {event.venue?.code
                                                    ? ` (${event.venue.code})`
                                                    : ''}
                                            </p>

                                            <p>
                                                <strong>Session Start:</strong>{' '}
                                                {formatSessionTime(event.sessionStartTime, event.sessionStart)}
                                            </p>

                                            <p>
                                                <strong>Session End:</strong>{' '}
                                                {formatSessionTime(event.sessionEndTime, event.sessionEnd)}
                                            </p>
                                        </>
                                    ) : event.isCancelled ? (
                                        <div className="event-cancelled-notice">
                                            <p>
                                                <strong>This event has been cancelled</strong>{' '}
                                                and is no longer available for registration.
                                            </p>
                                            {event.cancellation?.reason && (
                                                <p>
                                                    <strong>Reason:</strong>{' '}
                                                    {event.cancellation.reason}
                                                </p>
                                            )}
                                            {event.cancellation?.cancelledAt && (
                                                <p>
                                                    <strong>Cancelled:</strong>{' '}
                                                    {new Date(event.cancellation.cancelledAt).toLocaleString('en-PK', {
                                                        timeZone: 'Asia/Karachi'
                                                    })}
                                                </p>
                                            )}
                                            {event.cancellation?.previousSchedule?.venueName && (
                                                <p>
                                                    <strong>Previously scheduled:</strong>{' '}
                                                    Day {event.cancellation.previousSchedule.festivalDay},{' '}
                                                    {event.cancellation.previousSchedule.venueName}
                                                </p>
                                            )}
                                        </div>
                                    ) : (
                                        <p className="event-unscheduled-notice">
                                            This event has not yet been assigned
                                            a festival day, venue or session.
                                            Registration remains subject to the
                                            registration opening and closing times.
                                        </p>
                                    )}
                                </div>

                                <Link to="/events" className="back-events-button">
                                    Back to Events
                                </Link>

                            </section>

                            {event.format === 'Workshop' && !event.isCancelled && (
                                <WorkshopRegistration
                                    event={event}
                                    onRegistrationSuccess={handleRegistrationSuccess}
                                />
                            )}

                            {event.format === 'Competition' && !event.isCancelled && (
                                <section className="competition-actions">
                                    <h2>Competition Registration</h2>

                                    <p>
                                        Competitions require a team. Create your team,
                                        invite participants, and submit your team entry
                                        when your roster is ready.
                                    </p>

                                    <div className="competition-action-buttons">

                                        {event.state === 'Open' && (
                                            <Link
                                                to={`/participant/create-team?eventId=${id}`}
                                                className="competition-action-button"
                                            >
                                                Create Team
                                            </Link>
                                        )}

                                        <Link
                                            to={`/participant/submit-team-entry?eventId=${id}`}
                                            className="competition-action-button"
                                        >
                                            Submit Team Entry
                                        </Link>

                                        <Link
                                            to="/participant/invitations"
                                            className="competition-action-button secondary"
                                        >
                                            My Invitations
                                        </Link>

                                        <Link
                                            to={`/participant/invite-team-member?eventId=${id}`}
                                            className="competition-action-button secondary"
                                        >
                                            Invite Team Members
                                        </Link>

                                        <Link
                                            to="/participant/schedule"
                                            className="competition-action-button secondary"
                                        >
                                            My Schedule
                                        </Link>

                                        <Link
                                            to="/participant/withdraw-entry"
                                            className="competition-action-button secondary"
                                        >
                                            Withdraw Entry
                                        </Link>

                                    </div>

                                    {event.state !== 'Open' && (
                                        <p className="competition-registration-notice">
                                            Registration closed: new team creation
                                            is unavailable because registration is
                                            currently {event.state || 'not open'}.
                                            Existing confirmed and waiting-list
                                            entries remain visible in My Schedule.
                                        </p>
                                    )}
                                </section>
                            )}

                            {event.format === 'Competition' &&
                                (currentResultsState?.published ||
                                    !event.isCancelled) && (
                                    <section className="competition-actions">
                                        <h2>Competition Results</h2>

                                        {currentResultsState?.published ? (
                                            <p>
                                                Results have been published
                                                {currentResultsState.version
                                                    ? ` (version ${currentResultsState.version})`
                                                    : ''}
                                                . View the final rankings,
                                                criterion averages and total
                                                scores.
                                            </p>
                                        ) : currentResultsState?.published ===
                                          false ? (
                                            <p>
                                                Results have not been
                                                published yet. Rankings will
                                                appear on the results page
                                                once judging is complete and
                                                an organizer publishes them.
                                            </p>
                                        ) : (
                                            <p>
                                                View the published rankings
                                                for this competition, if
                                                available.
                                            </p>
                                        )}

                                        <div className="competition-action-buttons">
                                            <Link
                                                to={`/results?eventId=${id}`}
                                                className={
                                                    currentResultsState?.published
                                                        ? 'competition-action-button'
                                                        : 'competition-action-button secondary'
                                                }
                                            >
                                                {currentResultsState?.published
                                                    ? 'View Published Results'
                                                    : 'Check Results Page'}
                                            </Link>
                                        </div>
                                    </section>
                                )}
                        </>
                    ) : null}

                </div>
            </main>

            <Footer />
        </>
    );
}

export default EventDetails;
