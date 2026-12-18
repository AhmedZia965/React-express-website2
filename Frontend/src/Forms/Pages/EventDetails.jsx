
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import WorkshopRegistration from '../Participant/WorkshopRegistration';

import './EventDetails.css';

function EventDetails() {
    const { id } = useParams();

    const [event, setEvent] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchEventDetails = async () => {
            try {
                setIsLoading(true);
                setError('');

                const response = await axios.get(
                    `https://react-express-website2.onrender.com/api/events/${id}`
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
    }, [id]);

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
                                </div>

                                <h1>{event.title}</h1>

                                <p>{event.description}</p>

                                <div>
                                    <h3>Event Information</h3>

                                    <p>
                                        <strong>Organizer:</strong> {event.organizer}
                                    </p>

                                    <p>
                                        <strong>Capacity:</strong> {event.capacity}
                                    </p>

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

                                <Link to="/events" className="back-events-button">
                                    Back to Events
                                </Link>

                            </section>

                            {event.format === 'Workshop' && (
                                <WorkshopRegistration event={event} />
                            )}

                            {event.format === 'Competition' && (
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
                                                to="/participant/create-team"
                                                className="competition-action-button"
                                            >
                                                Create Team
                                            </Link>
                                        )}

                                        <Link
                                            to="/participant/submit-team-entry"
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
                                            to="/participant/invite-team-member"
                                            className="competition-action-button secondary"
                                        >
                                            Invite Team Members
                                        </Link>

                                    </div>

                                    {event.state !== 'Open' && (
                                        <p className="competition-registration-notice">
                                            New team creation is unavailable because
                                            registration is not currently open.
                                        </p>
                                    )}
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
