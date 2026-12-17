
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';

import {
    getAdminDashboard,
    getFestivalConfig,
    updateFestivalConfig
} from '../../Services/AdminApi/adminService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './AdminDashboard.css';

const festivalSchema = z.object({
    name: z.string()
        .trim()
        .min(2, 'Festival name is required.')
        .max(100),

    startDate: z.string()
        .min(1, 'Start date is required.'),

    endDate: z.string()
        .min(1, 'End date is required.')
}).refine((data) => {
    const start = new Date(`${data.startDate}T12:00:00+05:00`);
    const end = new Date(`${data.endDate}T12:00:00+05:00`);

    return (
        !Number.isNaN(start.getTime()) &&
        !Number.isNaN(end.getTime()) &&
        Math.round((end - start) / 86400000) === 2
    );
}, {
    message: 'The festival must run for exactly three consecutive days.',
    path: ['endDate']
});

function AdminDashboard() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const [dashboard, setDashboard] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    const [configLoading, setConfigLoading] = useState(true);
    const [configMessage, setConfigMessage] = useState('');
    const [configError, setConfigError] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isSubmitting }
    } = useForm({
        resolver: zodResolver(festivalSchema),
        defaultValues: {
            name: 'University Technology Festival',
            startDate: '',
            endDate: ''
        }
    });

    const handleLogout = () => {
        localStorage.removeItem('token');
        logout();
        navigate('/login', { replace: true });
    };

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

        const fetchConfig = async () => {
            try {
                const response = await getFestivalConfig();

                if (response.success && response.festival) {
                    reset({
                        name: response.festival.name,
                        startDate: new Date(response.festival.startDate)
                            .toLocaleDateString('en-CA', {
                                timeZone: 'Asia/Karachi'
                            }),
                        endDate: new Date(response.festival.endDate)
                            .toLocaleDateString('en-CA', {
                                timeZone: 'Asia/Karachi'
                            })
                    });
                }
            } catch (error) {
                if (error.response?.status !== 404) {
                    setConfigError(
                        error.response?.data?.message ||
                        'Failed to load festival configuration.'
                    );
                }
            } finally {
                setConfigLoading(false);
            }
        };

        fetchDashboard();
        fetchConfig();
    }, [reset]);

    const onSubmit = async (data) => {
        setConfigMessage('');
        setConfigError('');

        try {
            const response = await updateFestivalConfig(data);

            if (response.success) {
                setConfigMessage(response.message);

                reset({
                    name: response.festival.name,
                    startDate: new Date(response.festival.startDate)
                        .toLocaleDateString('en-CA', {
                            timeZone: 'Asia/Karachi'
                        }),
                    endDate: new Date(response.festival.endDate)
                        .toLocaleDateString('en-CA', {
                            timeZone: 'Asia/Karachi'
                        })
                });
            }
        } catch (error) {
            setConfigError(
                error.response?.data?.message ||
                'Failed to save festival configuration.'
            );
        }
    };

    const organizerCount =
        dashboard?.users?.organizers ??
        dashboard?.users?.totalOrganizers ?? 0;

    const participantCount =
        dashboard?.users?.participants ??
        dashboard?.users?.totalParticipants ?? 0;

    const judgeCount =
        dashboard?.users?.judges ??
        dashboard?.users?.totalJudges ?? 0;

    const totalAccounts =
        organizerCount + participantCount + judgeCount;

    return (
        <>
            <Navbar />

            <main className="admin-dashboard">

                {/* WELCOME SECTION */}

                <section className="admin-welcome">
                    <div className="admin-welcome-content">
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

                    <div className="admin-welcome-actions">
                        <div className="admin-welcome-icon">⚙️</div>

                        <button
                            type="button"
                            className="admin-logout-button"
                            onClick={handleLogout}
                        >
                            Sign Out
                        </button>
                    </div>
                </section>

                <section className="admin-dashboard-content">

                    {/* SECTION HEADING */}

                    <div className="admin-section-heading">
                        <span>CONTROL CENTER</span>
                        <h2>Administration Overview</h2>
                        <p>
                            Monitor festival activity and manage your
                            administration settings.
                        </p>
                    </div>

                    {isLoading && (
                        <div className="admin-loading">
                            Loading dashboard statistics...
                        </div>
                    )}

                    {error && (
                        <div className="admin-error">
                            {error}
                        </div>
                    )}

                    {/* DASHBOARD CARDS */}

                    <div className="admin-dashboard-grid">

                        {/* USER STATISTICS */}

                        <div className="admin-card admin-users-card">
                            <div className="admin-card-top">
                                <div className="admin-card-icon">👥</div>
                                <span className="admin-card-tag">ACCOUNTS</span>
                            </div>

                            <h3>User Management</h3>

                            <p>
                                Overview of registered users across
                                festival roles.
                            </p>

                            <div className="admin-user-table-wrapper">
                                <h4>User Statistics</h4>

                                <table className="admin-user-table">
                                    <thead>
                                        <tr>
                                            <th>Role</th>
                                            <th>Accounts</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        <tr>
                                            <td>
                                                <span className="admin-role-badge organizer-badge">
                                                    Organizer
                                                </span>
                                            </td>
                                            <td>{organizerCount}</td>
                                        </tr>

                                        <tr>
                                            <td>
                                                <span className="admin-role-badge participant-badge">
                                                    Participant
                                                </span>
                                            </td>
                                            <td>{participantCount}</td>
                                        </tr>

                                        <tr>
                                            <td>
                                                <span className="admin-role-badge judge-badge">
                                                    Judge
                                                </span>
                                            </td>
                                            <td>{judgeCount}</td>
                                        </tr>
                                    </tbody>

                                    <tfoot>
                                        <tr>
                                            <th>Total Accounts</th>
                                            <th>{totalAccounts}</th>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>

                            <Link to="/admin/users" className="admin-card-link">
                                Manage Users <span>→</span>
                            </Link>
                        </div>

                        {/* EVENT STATISTICS */}

                        <div className="admin-card">
                            <div className="admin-card-top">
                                <div className="admin-card-icon">📅</div>
                                <span className="admin-card-tag">EVENTS</span>
                            </div>

                            <h3>Festival Events</h3>

                            <p>
                                Festival-wide event publication and
                                current event status.
                            </p>

                            {dashboard ? (
                                <>
                                    <div className="admin-event-total">
                                        <strong>
                                            {dashboard.events?.totalPublished ?? 0}
                                        </strong>
                                        <span>Published Events</span>
                                    </div>

                                    <div className="admin-event-stats">
                                        <div>
                                            <span className="event-dot upcoming-dot"></span>
                                            <span>Upcoming</span>
                                            <strong>{dashboard.events?.upcoming ?? 0}</strong>
                                        </div>

                                        <div>
                                            <span className="event-dot open-dot"></span>
                                            <span>Open</span>
                                            <strong>{dashboard.events?.open ?? 0}</strong>
                                        </div>

                                        <div>
                                            <span className="event-dot closed-dot"></span>
                                            <span>Closed</span>
                                            <strong>{dashboard.events?.closed ?? 0}</strong>
                                        </div>
                                    </div>
                                </>
                            ) : (
                                <div className="admin-card-placeholder">
                                    Event statistics will appear here.
                                </div>
                            )}
                        </div>

                        {/* FESTIVAL CLOCK */}

                        <div className="admin-card">
                            <div className="admin-card-top">
                                <div className="admin-card-icon">🕒</div>
                                <span className="admin-card-tag">TIME CONTROL</span>
                            </div>

                            <h3>Festival Clock</h3>

                            <p>
                                Monitor the manually controlled festival
                                date and time.
                            </p>

                            <div className="admin-clock-display">
                                <span>Current Festival Time</span>

                                <strong>
                                    {dashboard?.festivalClock
                                        ? new Date(dashboard.festivalClock)
                                            .toLocaleString('en-PK', {
                                                timeZone: 'Asia/Karachi',
                                                dateStyle: 'medium',
                                                timeStyle: 'short'
                                            })
                                        : 'Not available'}
                                </strong>

                                <span className="admin-clock-note">
                                    Pakistan Standard Time (PKT)
                                </span>
                            </div>

                            <div className="admin-card-placeholder">
                                Clock controls can be added here.
                            </div>
                        </div>

                    </div>

                    {/* FESTIVAL CONFIGURATION */}

                    <section className="admin-account admin-config-section">
                        <div className="admin-section-heading">
                            <span>FESTIVAL SETTINGS</span>
                            <h2>Festival Configuration</h2>
                            <p>
                                Set the official festival name and
                                three consecutive festival dates.
                            </p>
                        </div>

                        {configLoading ? (
                            <p>Loading festival configuration...</p>
                        ) : (
                            <form
                                className="admin-config-form"
                                onSubmit={handleSubmit(onSubmit)}
                            >
                                <div className="admin-form-group">
                                    <label htmlFor="festivalName">
                                        Festival Name
                                    </label>

                                    <input
                                        id="festivalName"
                                        type="text"
                                        placeholder="Enter festival name"
                                        {...register('name')}
                                    />

                                    {errors.name && (
                                        <p className="form-error">
                                            {errors.name.message}
                                        </p>
                                    )}
                                </div>

                                <div className="admin-config-date-grid">
                                    <div className="admin-form-group">
                                        <label htmlFor="startDate">
                                            Festival Start Date
                                        </label>

                                        <input
                                            id="startDate"
                                            type="date"
                                            {...register('startDate')}
                                        />

                                        {errors.startDate && (
                                            <p className="form-error">
                                                {errors.startDate.message}
                                            </p>
                                        )}
                                    </div>

                                    <div className="admin-form-group">
                                        <label htmlFor="endDate">
                                            Festival End Date
                                        </label>

                                        <input
                                            id="endDate"
                                            type="date"
                                            {...register('endDate')}
                                        />

                                        {errors.endDate && (
                                            <p className="form-error">
                                                {errors.endDate.message}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <p className="admin-config-hint">
                                    The festival must last exactly three
                                    consecutive days.
                                </p>

                                {configError && (
                                    <p className="form-error">
                                        {configError}
                                    </p>
                                )}

                                {configMessage && (
                                    <p className="form-success">
                                        {configMessage}
                                    </p>
                                )}

                                <button
                                    type="submit"
                                    className="admin-save-button"
                                    disabled={isSubmitting}
                                >
                                    {isSubmitting
                                        ? 'Saving Configuration...'
                                        : 'Save Festival Configuration'}
                                </button>
                            </form>
                        )}
                    </section>

                    {/* ADMIN ACCOUNT */}

                    <section className="admin-account">
                        <div className="admin-section-heading">
                            <span>ACCOUNT INFORMATION</span>
                            <h2>Admin Account</h2>
                            <p>
                                Your current administrator account details.
                            </p>
                        </div>

                        <div className="admin-account-details">
                            <div>
                                <span>Name</span>
                                <strong>{user?.name || 'Not available'}</strong>
                            </div>

                            <div>
                                <span>Email</span>
                                <strong>{user?.email || 'Not available'}</strong>
                            </div>

                            <div>
                                <span>Role</span>
                                <strong>{user?.role || 'Administrator'}</strong>
                            </div>
                        </div>
                    </section>

                </section>
            </main>

            <Footer />
        </>
    );
}

export default AdminDashboard;
