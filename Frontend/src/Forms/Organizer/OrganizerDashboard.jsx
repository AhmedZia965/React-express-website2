
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';
import {
    getOrganizerEvents,
    getHomeData
} from '../../Services/OrganizerApi/organizerService';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './OrganizerDashboard.css';

function OrganizerDashboard() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const [festival, setFestival] = useState(null);
    const [festivalLoading, setFestivalLoading] = useState(true);
    const [festivalError, setFestivalError] = useState('');

    const handleLogout = () => {
        localStorage.removeItem('token');
        logout();
        navigate('/login', { replace: true });
    };

    // Fetch Organizer Events
    useEffect(() => {
        const fetchEvents = async () => {
            try {
                setLoading(true);

                const response = await getOrganizerEvents();

                if (response.success) {
                    setEvents(response.events || []);
                } else {
                    setError(
                        response.message ||
                        'Failed to load event statistics.'
                    );
                }
            } catch (error) {
                setError(
                    error.response?.data?.message ||
                    'Failed to load event statistics.'
                );
            } finally {
                setLoading(false);
            }
        };

        fetchEvents();
    }, []);

    // Fetch Festival Information
    useEffect(() => {
        const fetchFestival = async () => {
            try {
                setFestivalLoading(true);

                const response = await getHomeData();

                if (response.success) {
                    setFestival(response.home);
                } else {
                    setFestivalError(
                        response.message ||
                        'Failed to load festival information.'
                    );
                }
            } catch (error) {
                setFestivalError(
                    error.response?.data?.message ||
                    'Failed to load festival information.'
                );
            } finally {
                setFestivalLoading(false);
            }
        };

        fetchFestival();
    }, []);

    const totalEvents = events.length;

    const publishedEvents = events.filter(
        event => event.isPublished && !event.isCancelled
    ).length;

    const draftEvents = events.filter(
        event => !event.isPublished && !event.isCancelled
    ).length;

    const cancelledEvents = events.filter(
        event => event.isCancelled
    ).length;

    return (
        <>
            <Navbar />

            <main className="organizer-dashboard">

                {/* Welcome Section */}
                <section className="organizer-welcome">
                    <div>
                        <span className="organizer-label">
                            ORGANIZER PORTAL
                        </span>

                        <h1>
                            Welcome, {user?.name || 'Organizer'}!
                        </h1>

                        <p>
                            Manage your festival events and keep track
                            of your event activities.
                        </p>

                        <button
                            type="button"
                            className="organizer-logout-button"
                            onClick={handleLogout}
                        >
                            Sign Out
                        </button>
                    </div>

                    <div className="organizer-welcome-icon">
                        📋
                    </div>
                </section>

                {/* Upcoming Festival Section */}
                <section className="organizer-festival-section">

                    <div className="organizer-section-heading">
                        <h2>Upcoming Festival</h2>

                        <p>
                            Festival schedule and current festival information.
                        </p>
                    </div>

                    {festivalLoading ? (
                        <p>Loading festival information...</p>
                    ) : festivalError ? (
                        <p className="organizer-error">
                            {festivalError}
                        </p>
                    ) : festival ? (
                        <div className="organizer-festival-card">

                            <span className="organizer-label">
                                UNIVERSITY TECHNOLOGY FESTIVAL
                            </span>

                            <h2>{festival.festivalName}</h2>

                            <div className="organizer-festival-details">

                                <div>
                                    <strong>Start Date</strong>

                                    <p>
                                        {new Date(
                                            festival.startDate
                                        ).toLocaleDateString(
                                            'en-GB',
                                            {
                                                timeZone: 'Asia/Karachi'
                                            }
                                        )}
                                    </p>
                                </div>

                                <div>
                                    <strong>End Date</strong>

                                    <p>
                                        {new Date(
                                            festival.endDate
                                        ).toLocaleDateString(
                                            'en-GB',
                                            {
                                                timeZone: 'Asia/Karachi'
                                            }
                                        )}
                                    </p>
                                </div>

                                <div>
                                    <strong>Festival Clock (PKT)</strong>

                                    <p>
                                        {new Date(
                                            festival.festivalClock
                                        ).toLocaleString(
                                            'en-GB',
                                            {
                                                timeZone: 'Asia/Karachi',
                                                dateStyle: 'medium',
                                                timeStyle: 'short'
                                            }
                                        )}
                                    </p>
                                </div>

                                <div>
                                    <strong>Published Events</strong>

                                    <p>
                                        {festival.totalPublishedEvents}
                                    </p>
                                </div>

                            </div>
                        </div>
                    ) : null}

                </section>

                {/* Dashboard Content */}
                <section className="organizer-dashboard-content">

                    <div className="organizer-section-heading">
                        <h2>Your Dashboard</h2>

                        <p>
                            Manage your events and organizer account.
                        </p>
                    </div>

                    <div className="organizer-dashboard-grid">

                        {/* Manage Events */}
                        <div className="organizer-card">

                            <div className="organizer-card-icon">
                                📅
                            </div>

                            <h3>Manage Events</h3>

                            <p>
                                Create, edit, publish, and manage
                                your festival events.
                            </p>

                            <Link to="/organizer/events">
                                Manage Events →
                            </Link>

                        </div>

                        {/* Attendance Management */}
                        <div className="organizer-card">

                            <div className="organizer-card-icon">
                                📋
                            </div>

                            <h3>Attendance Management</h3>

                            <p>
                                Open attendance for scheduled events,
                                mark confirmed participants present
                                or absent, and finalize attendance.
                            </p>

                            <Link to="/organizer/attendance">
                                Manage Attendance →
                            </Link>

                        </div>

                        {/* Withdraw Entry */}
                        <div className="organizer-card">

                            <div className="organizer-card-icon">
                                ↩️
                            </div>

                            <h3>Withdraw Entry</h3>

                            <p>
                                Withdraw a participant or team entry with a
                                reason. The payer is entitled to 100% of
                                verified payments.
                            </p>

                            <Link to="/organizer/withdraw-entry">
                                Withdraw an Entry →
                            </Link>

                        </div>

                        {/* Account Information */}
                        <div className="organizer-card">

                            <div className="organizer-card-icon">
                                👤
                            </div>

                            <h3>Account Information</h3>

                            <p>
                                View your organizer account details.
                            </p>

                            <div className="organizer-account-info">

                                <span>
                                    <strong>Name:</strong>{' '}
                                    {user?.name || 'Not available'}
                                </span>

                                <span>
                                    <strong>Email:</strong>{' '}
                                    {user?.email || 'Not available'}
                                </span>

                                <span>
                                    <strong>Role:</strong>{' '}
                                    {user?.role || 'Organizer'}
                                </span>

                            </div>

                        </div>

                    </div>

                    {/* Event Statistics */}
                    <div className="organizer-section-heading organizer-stats-heading">

                        <h2>Event Statistics</h2>

                        <p>
                            Overview of your created events.
                        </p>

                    </div>

                    {loading ? (
                        <p>Loading event statistics...</p>
                    ) : error ? (
                        <p className="organizer-error">{error}</p>
                    ) : (
                        <div className="organizer-stats-grid">

                            {/* Total Events */}
                            <div className="organizer-stat-card">

                                <span className="organizer-stat-icon">
                                    📊
                                </span>

                                <div>
                                    <h3>Total Events</h3>
                                    <p>{totalEvents}</p>
                                </div>

                            </div>

                            {/* Published Events */}
                            <div className="organizer-stat-card">

                                <span className="organizer-stat-icon">
                                    ✅
                                </span>

                                <div>
                                    <h3>Published Events</h3>
                                    <p>{publishedEvents}</p>
                                </div>

                            </div>

                            {/* Draft Events */}
                            <div className="organizer-stat-card">

                                <span className="organizer-stat-icon">
                                    📝
                                </span>

                                <div>
                                    <h3>Draft Events</h3>
                                    <p>{draftEvents}</p>
                                </div>

                            </div>

                            {/* Cancelled Events */}
                            <div className="organizer-stat-card">

                                <span className="organizer-stat-icon">
                                    🚫
                                </span>

                                <div>
                                    <h3>Cancelled Events</h3>
                                    <p>{cancelledEvents}</p>
                                </div>

                            </div>

                        </div>
                    )}

                </section>

            </main>

            <Footer />
        </>
    );
}

export default OrganizerDashboard;
