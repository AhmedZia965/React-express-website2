
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';
import { getAdminDashboard } from '../../Services/AdminApi/adminService';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './AdminDashboard.css';

function AdminDashboard() {
    const { user } = useAuth();

    const [dashboard, setDashboard] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchDashboard = async () => {
            try {
                const response = await getAdminDashboard();

                if (response.success) {
                    setDashboard(response.dashboard);
                }
            } catch (error) {
                setError(
                    error.response?.data?.message ||
                    'Failed to load dashboard statistics.'
                );
            } finally {
                setIsLoading(false);
            }
        };

        fetchDashboard();
    }, []);

    return (
        <>
            <Navbar />

            <main className="admin-dashboard">

                <section className="admin-welcome">
                    <div>
                        <span className="admin-label">
                            ADMINISTRATOR PORTAL
                        </span>

                        <h1>
                            Welcome, {user?.name || 'Administrator'}!
                        </h1>

                        <p>
                            Manage festival settings, users, events,
                            and the festival clock from one place.
                        </p>
                    </div>

                    <div className="admin-welcome-icon">
                        ⚙️
                    </div>
                </section>

                <section className="admin-dashboard-content">

                    <div className="admin-section-heading">
                        <h2>Administration</h2>
                        <p>
                            Access the main festival management sections.
                        </p>
                    </div>

                    {isLoading && (
                        <p>Loading dashboard statistics...</p>
                    )}

                    {error && (
                        <p>{error}</p>
                    )}

                    <div className="admin-dashboard-grid">

                        <div className="admin-card">
                            <div className="admin-card-icon">👥</div>

                            <h3>Manage Users</h3>

                            <p>
                                Create organizer and judge accounts,
                                and search or filter registered users.
                            </p>

                            {dashboard && (
                                <p>
                                    **Total Accounts:** {
                                        dashboard.users.admins +
                                        dashboard.users.organizers +
                                        dashboard.users.participants +
                                        dashboard.users.judges
                                    }
                                    <br />
                                    Organizers: {dashboard.users.organizers}
                                    <br />
                                    Participants: {dashboard.users.participants}
                                    <br />
                                    Judges: {dashboard.users.judges}
                                    <br />
                                    Admins: {dashboard.users.admins}
                                </p>
                            )}

                            <Link to="/admin/users">
                                Manage Users →
                            </Link>
                        </div>

                        <div className="admin-card">
                            <div className="admin-card-icon">📅</div>

                            <h3>Festival Events</h3>

                            <p>
                                View festival-wide event information
                                and manage event administration.
                            </p>

                            {dashboard && (
                                <p>
                                    **Published Events:** {dashboard.events.totalPublished}
                                    <br />
                                    Upcoming: {dashboard.events.upcoming}
                                    <br />
                                    Open: {dashboard.events.open}
                                    <br />
                                    Closed: {dashboard.events.closed}
                                </p>
                            )}
                        </div>

                        <div className="admin-card">
                            <div className="admin-card-icon">🕒</div>

                            <h3>Festival Clock</h3>

                            <p>
                                Configure and manually advance the
                                festival's current date and time.
                            </p>

                            {dashboard && (
                                <p>
                                    **Current Festival Time:**
                                    <br />
                                    {new Date(dashboard.festivalClock).toLocaleString()}
                                </p>
                            )}
                        </div>

                        <div className="admin-card">
                            <div className="admin-card-icon">⚙️</div>

                            <h3>Festival Configuration</h3>

                            <p>
                                Configure the festival dates and
                                settings according to festival rules.
                            </p>
                        </div>

                    </div>

                    <section className="admin-account">
                        <h2>Admin Account</h2>

                        <div className="admin-account-details">
                            <span>
                                <strong>Name:</strong> {user?.name || 'Not available'}
                            </span>

                            <span>
                                <strong>Email:</strong> {user?.email || 'Not available'}
                            </span>

                            <span>
                                <strong>Role:</strong> {user?.role || 'Administrator'}
                            </span>
                        </div>
                    </section>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default AdminDashboard;
