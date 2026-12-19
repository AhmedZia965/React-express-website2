import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './ParticipantDashboard.css';

function ParticipantDashboard() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const handleLogout = () => {
        localStorage.removeItem('token');
        logout();
        navigate('/login', { replace: true });
    };

    return (
        <>
            <Navbar />

            <main className="participant-dashboard">

                {/* WELCOME SECTION */}

                <section className="participant-welcome">
                    <div>
                        <span className="participant-label">
                            PARTICIPANT PORTAL
                        </span>

                        <h1>
                            Welcome, {user?.name || 'Participant'}!
                        </h1>

                        <p>
                            Manage your profile and explore the
                            University Technology Festival.
                        </p>

                        <button
                            type="button"
                            className="participant-logout-button"
                            onClick={handleLogout}
                        >
                            Sign Out
                        </button>
                    </div>

                    <div className="participant-welcome-icon">
                        🎓
                    </div>
                </section>

                {/* DASHBOARD CONTENT */}

                <section className="participant-dashboard-content">

                    <div className="participant-section-heading">
                        <h2>Your Dashboard</h2>
                        <p>
                            Access your participant account and festival activities.
                        </p>
                    </div>

                    <div className="participant-dashboard-grid">

                        {/* PROFILE CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                👤
                            </div>

                            <h3>My Profile</h3>

                            <p>
                                View and update your personal information,
                                university, and account details.
                            </p>

                            <Link to="/participant/profile">
                                Manage Profile →
                            </Link>
                        </div>

                        {/* EVENTS CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                📅
                            </div>

                            <h3>Browse Events</h3>

                            <p>
                                Explore available workshops and competitions
                                at the University Technology Festival.
                            </p>

                            <Link to="/events">
                                Explore Events →
                            </Link>
                        </div>

                        {/* MY REGISTRATIONS CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                🎟️
                            </div>

                            <h3>My Registrations</h3>

                            <p>
                                View the workshops and competitions
                                you have successfully registered for.
                            </p>

                            <Link to="/participant/registrations">
                                View Registrations →
                            </Link>
                        </div>

                        {/* MY SCHEDULE CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                🗓️
                            </div>

                            <h3>My Schedule</h3>

                            <p>
                                View your confirmed festival sessions,
                                unscheduled commitments and waiting-list entries.
                            </p>

                            <Link to="/participant/schedule">
                                View My Schedule →
                            </Link>
                        </div>

                        {/* COMPETITION RESULTS CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                🏆
                            </div>

                            <h3>Competition Results</h3>

                            <p>
                                See your team&apos;s published rank and
                                scores in My Schedule, and browse the
                                public rankings for every competition.
                            </p>

                            <Link to="/participant/schedule">
                                View My Results →
                            </Link>

                            <Link to="/results">
                                Public Results →
                            </Link>
                        </div>

                        {/* MY INVOICES CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                💳
                            </div>

                            <h3>My Invoices</h3>

                            <p>
                                View your registration invoices, outstanding
                                balances, payment history and payment status.
                            </p>

                            <Link to="/participant/invoices">
                                View Invoices →
                            </Link>
                        </div>

                        {/* NOTIFICATIONS CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                🔔
                            </div>

                            <h3>Notifications</h3>

                            <p>
                                Schedule, payment, refund, withdrawal and
                                cancellation updates for your entries.
                            </p>

                            <Link to="/participant/notifications">
                                View Notifications →
                            </Link>
                        </div>

                        {/* WITHDRAW ENTRY CARD */}

                        <div className="participant-card">
                            <div className="participant-card-icon">
                                ↩️
                            </div>

                            <h3>Withdraw Entry</h3>

                            <p>
                                Withdraw a confirmed or waiting-list
                                registration you no longer want.
                            </p>

                            <Link to="/participant/withdraw-entry">
                                Withdraw an Entry →
                            </Link>
                        </div>

                    </div>

                    {/* ACCOUNT INFORMATION */}

                    <div className="participant-account">
                        <h2>Account Information</h2>

                        <div className="participant-account-details">

                            <div>
                                <span>Full Name</span>
                                <strong>{user?.name || 'Not available'}</strong>
                            </div>

                            <div>
                                <span>Email Address</span>
                                <strong>{user?.email || 'Not available'}</strong>
                            </div>

                            <div>
                                <span>University</span>
                                <strong>{user?.university || 'Not available'}</strong>
                            </div>

                            <div>
                                <span>Division</span>
                                <strong>{user?.division || 'Not available'}</strong>
                            </div>

                            <div>
                                <span>Account Role</span>
                                <strong>{user?.role || 'Participant'}</strong>
                            </div>

                        </div>
                    </div>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default ParticipantDashboard;