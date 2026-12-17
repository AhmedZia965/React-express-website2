
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';
import { getOrganizerEvents } from '../../Services/OrganizerApi/organizerService';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './OrganizerDashboard.css';

function OrganizerDashboard() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const handleLogout = () => {
        localStorage.removeItem('token');
        logout();
        navigate('/login', { replace: true });
    };

    useEffect(() => {
        const fetchEvents = async () => {
            try {
                setLoading(true);

                const response = await getOrganizerEvents();

                if (response.success) {
                    setEvents(response.events);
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

    const totalEvents = events.length;

    const publishedEvents = events.filter(
        event => event.isPublished
    ).length;

    const draftEvents = events.filter(
        event => !event.isPublished
    ).length;

    return (
        <>
            <Navbar />

            <main className="organizer-dashboard">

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

                <section className="organizer-dashboard-content">

                    <div className="organizer-section-heading">
                        <h2>Your Dashboard</h2>

                        <p>
                            Manage your events and organizer account.
                        </p>
                    </div>

                    <div className="organizer-dashboard-grid">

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

                            <div className="organizer-stat-card">
                                <span className="organizer-stat-icon">
                                    📊
                                </span>

                                <div>
                                    <h3>Total Events</h3>
                                    <p>{totalEvents}</p>
                                </div>
                            </div>

                            <div className="organizer-stat-card">
                                <span className="organizer-stat-icon">
                                    ✅
                                </span>

                                <div>
                                    <h3>Published Events</h3>
                                    <p>{publishedEvents}</p>
                                </div>
                            </div>

                            <div className="organizer-stat-card">
                                <span className="organizer-stat-icon">
                                    📝
                                </span>

                                <div>
                                    <h3>Draft Events</h3>
                                    <p>{draftEvents}</p>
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
