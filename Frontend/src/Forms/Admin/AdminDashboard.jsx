import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';

import {
    getAdminDashboard,
    getAdminEvents,
    deleteAdminEvent,
    cancelAdminEvent,
    getAdminVenues,
    createAdminVenue,
    updateAdminVenue,
    deleteAdminVenue,
    getFestivalConfig,
    updateFestivalConfig,
    advanceFestivalClock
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

const venueSchema = z.object({
    code: z.string()
        .trim()
        .min(1, 'Venue code is required.')
        .regex(/^[A-Za-z0-9]+$/, 'Use letters and numbers only.'),

    name: z.string()
        .trim()
        .min(2, 'Venue name must contain at least 2 characters.')
        .max(100, 'Venue name cannot exceed 100 characters.'),

    capacity: z.string()
        .min(1, 'Venue capacity is required.')
        .refine(
            value => Number.isInteger(Number(value)) && Number(value) > 0,
            'Capacity must be a positive whole number.'
        )
});

const cancellationSchema = z.object({
    reason: z.string()
        .trim()
        .min(5, 'Cancellation reason must contain at least 5 characters.')
        .max(500, 'Cancellation reason cannot exceed 500 characters.')
});

function AdminDashboard() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const [dashboard, setDashboard] = useState(null);
    const [events, setEvents] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [eventsLoading, setEventsLoading] = useState(true);
    const [error, setError] = useState('');
    const [eventsError, setEventsError] = useState('');

    const [deletingEventId, setDeletingEventId] = useState(null);
    const [cancellingEvent, setCancellingEvent] = useState(null);
    const [cancelSubmitting, setCancelSubmitting] = useState(false);
    const [eventsMessage, setEventsMessage] = useState('');

    const [eventSearch, setEventSearch] = useState('');
    const [eventStatus, setEventStatus] = useState('All');
    const [eventFormat, setEventFormat] = useState('All');
    const [eventState, setEventState] = useState('All');

    const [venues, setVenues] = useState([]);
    const [venuesLoading, setVenuesLoading] = useState(true);
    const [venuesError, setVenuesError] = useState('');
    const [venueMessage, setVenueMessage] = useState('');
    const [venueSubmitting, setVenueSubmitting] = useState(false);
    const [editingVenueId, setEditingVenueId] = useState(null);
    const [deletingVenueId, setDeletingVenueId] = useState(null);

    const [configLoading, setConfigLoading] = useState(true);
    const [configMessage, setConfigMessage] = useState('');
    const [configError, setConfigError] = useState('');

    const [clockInput, setClockInput] = useState('');
    const [clockMessage, setClockMessage] = useState('');
    const [clockError, setClockError] = useState('');
    const [clockSubmitting, setClockSubmitting] = useState(false);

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

    const {
        register: registerVenue,
        handleSubmit: handleVenueSubmit,
        reset: resetVenue,
        setValue: setVenueValue,
        watch: watchVenue,
        formState: { errors: venueFormErrors }
    } = useForm({
        resolver: zodResolver(venueSchema),
        defaultValues: {
            code: '',
            name: '',
            capacity: ''
        }
    });

    const {
        register: registerCancellation,
        handleSubmit: handleCancellationSubmit,
        reset: resetCancellation,
        formState: { errors: cancellationErrors }
    } = useForm({
        resolver: zodResolver(cancellationSchema),
        defaultValues: { reason: '' }
    });

    // Server-provided allocation data drives the capacity preview; the
    // server re-checks on save and remains the authority.
    const editingVenue = venues.find(venue => venue._id === editingVenueId) || null;
    const proposedCapacity = Number(watchVenue('capacity'));
    const venueAllocations = editingVenue?.allocations || [];
    const allocationsAtRisk = Number.isInteger(proposedCapacity) && proposedCapacity > 0
        ? venueAllocations.filter(allocation => allocation.requiredSeats > proposedCapacity)
        : [];

    const handleLogout = () => {
        localStorage.removeItem('token');
        logout();
        navigate('/login', { replace: true });
    };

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

    const fetchEvents = async () => {
        try {
            setEventsLoading(true);
            setEventsError('');

            const response = await getAdminEvents();

            if (response.success) {
                setEvents(response.events || []);
            }
        } catch (error) {
            setEventsError(
                error.response?.data?.message ||
                'Failed to load festival events.'
            );
        } finally {
            setEventsLoading(false);
        }
    };

    const fetchVenues = async () => {
        try {
            setVenuesLoading(true);
            setVenuesError('');

            const response = await getAdminVenues();

            if (response.success) {
                setVenues(response.venues || []);
            }
        } catch (error) {
            setVenuesError(
                error.response?.data?.message ||
                'Failed to load venues.'
            );
        } finally {
            setVenuesLoading(false);
        }
    };

    // Cancel a published event. Cancellation preserves the public
    // record and financial history; it cannot be reopened.
    const handleCancelEvent = async (data) => {
        const reason = data.reason.trim();
        if (!cancellingEvent) return;
        try {
            setCancelSubmitting(true);
            setEventsError('');
            setEventsMessage('');
            const response = await cancelAdminEvent(cancellingEvent._id, reason);
            const cancellation = response.cancellation || {};
            setEventsMessage(
                response.message ||
                `Event cancelled. ${cancellation.affectedEntries ?? 0} active entries withdrawn; refunds are now fully refundable.`
            );
            setCancellingEvent(null);
            resetCancellation({ reason: '' });
            await fetchEvents();
        } catch (error) {
            setEventsError(
                error.response?.data?.message || 'Failed to cancel event.'
            );
        } finally {
            setCancelSubmitting(false);
        }
    };

    // Delete Festival Event (drafts with no history only; the server
    // rejects deletion of published/cancelled/financially active events)
    const handleDeleteEvent = async (event) => {
        const confirmed = window.confirm(
            `Are you sure you want to permanently delete the draft "${event.title}" (${event.code})?\n\nThis action cannot be undone. Published events must be cancelled instead so history is preserved.`
        );

        if (!confirmed) {
            return;
        }

        try {
            setDeletingEventId(event._id);
            setEventsError('');

            const response = await deleteAdminEvent(event._id);

            if (response.success) {
                await fetchEvents();
            }
        } catch (error) {
            setEventsError(
                error.response?.data?.message ||
                'Failed to delete event.'
            );
        } finally {
            setDeletingEventId(null);
        }
    };

    // Create or Update Venue
    const handleVenueSave = async (data) => {
        setVenueMessage('');
        setVenuesError('');

        const venueData = {
            code: data.code.trim().toUpperCase(),
            name: data.name.trim(),
            capacity: Number(data.capacity)
        };

        try {
            setVenueSubmitting(true);

            let response;

            if (editingVenueId) {
                response = await updateAdminVenue(
                    editingVenueId,
                    venueData
                );
            } else {
                response = await createAdminVenue(venueData);
            }

            if (response.success) {
                setVenueMessage(
                    response.message ||
                    (editingVenueId
                        ? 'Venue updated successfully.'
                        : 'Venue created successfully.')
                );

                setEditingVenueId(null);

                resetVenue({
                    code: '',
                    name: '',
                    capacity: ''
                });

                await fetchVenues();
            }
        } catch (error) {
            const affected = error.response?.data?.affectedEvents;
            let message = error.response?.data?.message || 'Failed to save venue.';
            if (affected?.length) {
                message += '\nAllocations that would no longer fit: ' +
                    affected.map(event =>
                        `${event.eventCode} (${event.requiredSeats} seats required)`
                    ).join(', ');
            }
            setVenuesError(message);
        } finally {
            setVenueSubmitting(false);
        }
    };

    // Load Venue Details for Editing
    const handleEditVenue = (venue) => {
        setEditingVenueId(venue._id);
        setVenueMessage('');
        setVenuesError('');

        setVenueValue('code', venue.code || '');
        setVenueValue('name', venue.name || '');
        setVenueValue('capacity', String(venue.capacity || ''));
    };

    // Cancel Venue Editing
    const handleCancelVenueEdit = () => {
        setEditingVenueId(null);

        resetVenue({
            code: '',
            name: '',
            capacity: ''
        });

        setVenueMessage('');
        setVenuesError('');
    };

    // Delete Venue
    const handleDeleteVenue = async (venue) => {
        const confirmed = window.confirm(
            `Are you sure you want to delete venue "${venue.name}" (${venue.code})?\n\nVenues assigned to scheduled events cannot be deleted.`
        );

        if (!confirmed) {
            return;
        }

        try {
            setDeletingVenueId(venue._id);
            setVenueMessage('');
            setVenuesError('');

            const response = await deleteAdminVenue(venue._id);

            if (response.success) {
                setVenueMessage(
                    response.message || 'Venue deleted successfully.'
                );

                if (editingVenueId === venue._id) {
                    handleCancelVenueEdit();
                }

                await fetchVenues();
            }
        } catch (error) {
            const affectedEvents = error.response?.data?.affectedEvents;

            let message =
                error.response?.data?.message ||
                'Failed to delete venue.';

            if (affectedEvents?.length) {
                message += '\nAffected events: ' +
                    affectedEvents.map(event =>
                        event.eventCode || event.eventTitle || event.eventId
                    ).join(', ');
            }

            setVenuesError(message);
        } finally {
            setDeletingVenueId(null);
        }
    };

    useEffect(() => {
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
        fetchEvents();
        fetchVenues();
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

    const handleAdvanceClock = async (e) => {
        e.preventDefault();

        setClockMessage('');
        setClockError('');

        if (!clockInput) {
            setClockError('Please select a new festival date and time.');
            return;
        }

        const selectedDate = new Date(`${clockInput}:00+05:00`);

        if (
            Number.isNaN(selectedDate.getTime()) ||
            selectedDate.getSeconds() !== 0 ||
            selectedDate.getMilliseconds() !== 0
        ) {
            setClockError('Please select a valid date and time.');
            return;
        }

        try {
            setClockSubmitting(true);

            const response = await advanceFestivalClock({
                festivalClock: selectedDate.toISOString()
            });

            if (response.success) {
                setClockMessage(response.message);
                setClockInput('');

                await fetchDashboard();
            }
        } catch (error) {
            setClockError(
                error.response?.data?.message ||
                'Failed to advance festival clock.'
            );
        } finally {
            setClockSubmitting(false);
        }
    };

    const organizerCount = dashboard?.users?.organizers ?? 0;
    const participantCount = dashboard?.users?.participants ?? 0;
    const judgeCount = dashboard?.users?.judges ?? 0;
    const adminCount = dashboard?.users?.admins ?? 0;

    const totalAccounts =
        organizerCount + participantCount + judgeCount + adminCount;

    const publishedCount = events.filter(event => event.isPublished && !event.isCancelled).length;
    const draftCount = events.filter(event => !event.isPublished && !event.isCancelled).length;
    const cancelledCount = events.filter(event => event.isCancelled).length;

    const getEventState = (event) => {
        if (event.isCancelled) {
            return 'Cancelled';
        }

        if (!event.isPublished) {
            return 'Draft';
        }

        if (!dashboard?.festivalClock) {
            return 'Unavailable';
        }

        const clock = new Date(dashboard.festivalClock);

        const opening = new Date(event.openingTime);
        const closing = new Date(event.closingTime);

        if (clock < opening) return 'Upcoming';
        if (clock < closing) return 'Open';

        return 'Closed';
    };

    const filteredEvents = events.filter(event => {
        const search = eventSearch.trim().toLowerCase();

        const matchesSearch =
            !search ||
            event.title?.toLowerCase().includes(search) ||
            event.code?.toLowerCase().includes(search);

        const matchesStatus =
            eventStatus === 'All' ||
            (eventStatus === 'Published' && event.isPublished && !event.isCancelled) ||
            (eventStatus === 'Draft' && !event.isPublished && !event.isCancelled) ||
            (eventStatus === 'Cancelled' && event.isCancelled);

        const matchesFormat =
            eventFormat === 'All' ||
            event.format === eventFormat;

        const matchesState =
            eventState === 'All' ||
            getEventState(event) === eventState;

        return (
            matchesSearch &&
            matchesStatus &&
            matchesFormat &&
            matchesState
        );
    });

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
                            Your central control panel for managing
                            festival events, users, and settings.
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

                    {/* OVERVIEW */}

                    <div className="admin-section-heading">
                        <span>CONTROL CENTER</span>
                        <h2>Administration Overview</h2>
                        <p>
                            A complete overview of your festival
                            administration.
                        </p>
                    </div>

                    {isLoading && (
                        <div className="admin-loading">
                            Loading dashboard statistics...
                        </div>
                    )}

                    {error && (
                        <div className="admin-error">{error}</div>
                    )}

                    <div className="admin-overview-grid">

                        <div className="admin-overview-card">
                            <span className="admin-overview-icon">👥</span>
                            <span>Total Accounts</span>
                            <strong>{isLoading ? '...' : totalAccounts}</strong>
                            <small>Across all festival roles</small>
                        </div>

                        <div className="admin-overview-card">
                            <span className="admin-overview-icon">🎤</span>
                            <span>Organizers</span>
                            <strong>{isLoading ? '...' : organizerCount}</strong>
                            <small>Event management accounts</small>
                        </div>

                        <div className="admin-overview-card">
                            <span className="admin-overview-icon">🎓</span>
                            <span>Participants</span>
                            <strong>{isLoading ? '...' : participantCount}</strong>
                            <small>Registered participants</small>
                        </div>

                        <div className="admin-overview-card">
                            <span className="admin-overview-icon">⚖️</span>
                            <span>Judges</span>
                            <strong>{isLoading ? '...' : judgeCount}</strong>
                            <small>Festival judge accounts</small>
                        </div>

                        <div className="admin-overview-card">
                            <span className="admin-overview-icon">📅</span>
                            <span>Published Events</span>
                            <strong>{eventsLoading ? '...' : publishedCount}</strong>
                            <small>Available to participants</small>
                        </div>

                        <div className="admin-overview-card">
                            <span className="admin-overview-icon">📝</span>
                            <span>Draft Events</span>
                            <strong>{eventsLoading ? '...' : draftCount}</strong>
                            <small>Awaiting publication</small>
                        </div>

                    </div>

                    {/* EVENT MANAGEMENT */}

                    <section className="admin-events-section">

                        <div className="admin-section-heading">
                            <span>FESTIVAL MANAGEMENT</span>
                            <h2>All Festival Events</h2>
                            <p>
                                View events created by every organizer,
                                including unpublished drafts.
                            </p>
                        </div>

                        <div className="admin-event-summary">
                            <div>
                                <strong>{events.length}</strong>
                                <span>Total Events</span>
                            </div>

                            <div>
                                <strong>{publishedCount}</strong>
                                <span>Published</span>
                            </div>

                            <div>
                                <strong>{draftCount}</strong>
                                <span>Drafts</span>
                            </div>

                            <div>
                                <strong>{cancelledCount}</strong>
                                <span>Cancelled</span>
                            </div>
                        </div>

                        <div className="admin-event-filters">

                            <input
                                type="text"
                                placeholder="Search by event title or code..."
                                value={eventSearch}
                                onChange={(e) => setEventSearch(e.target.value)}
                            />

                            <select
                                value={eventStatus}
                                onChange={(e) => setEventStatus(e.target.value)}
                            >
                                <option value="All">All Publication Status</option>
                                <option value="Published">Published</option>
                                <option value="Draft">Draft</option>
                                <option value="Cancelled">Cancelled</option>
                            </select>

                            <select
                                value={eventFormat}
                                onChange={(e) => setEventFormat(e.target.value)}
                            >
                                <option value="All">All Formats</option>
                                <option value="Workshop">Workshop</option>
                                <option value="Competition">Competition</option>
                            </select>

                            <select
                                value={eventState}
                                onChange={(e) => setEventState(e.target.value)}
                            >
                                <option value="All">All Event States</option>
                                <option value="Upcoming">Upcoming</option>
                                <option value="Open">Open</option>
                                <option value="Closed">Closed</option>
                                <option value="Draft">Draft</option>
                                <option value="Cancelled">Cancelled</option>
                            </select>

                        </div>

                        {eventsMessage && (
                            <div className="payments-success">{eventsMessage}</div>
                        )}

                        {cancellingEvent && (
                            <form className="admin-cancel-panel" onSubmit={handleCancellationSubmit(handleCancelEvent)}>
                                <h3>
                                    Cancel “{cancellingEvent.title}” ({cancellingEvent.code})?
                                </h3>
                                <p>
                                    This permanently cancels the event and cannot be
                                    reopened. Its venue and judges are released,{' '}
                                    {cancellingEvent.activeEntries ?? 0} active entries
                                    are withdrawn, pending invitations end, unpaid
                                    balances and pending payments are voided, and every
                                    verified payment becomes fully refundable (including
                                    previously withdrawn entries, minus refunds already
                                    paid). Affected entrants, the organizer and judges
                                    are notified, and eligible waiting claims elsewhere
                                    are settled.
                                </p>
                                <p>
                                    Current refund due: PKR {cancellingEvent.refundDue ?? 0}
                                    {' · '}Outstanding balance: PKR {cancellingEvent.outstandingBalance ?? 0}
                                </p>
                                <label htmlFor="cancellationReason">
                                    Cancellation reason (shown publicly)
                                </label>
                                <textarea
                                    id="cancellationReason"
                                    maxLength={500}
                                    rows={3}
                                    placeholder="Why is this event being cancelled?"
                                    {...registerCancellation('reason')}
                                />
                                {cancellationErrors.reason && (
                                    <p className="form-error">
                                        {cancellationErrors.reason.message}
                                    </p>
                                )}
                                <div className="admin-cancel-actions">
                                    <button
                                        type="submit"
                                        className="admin-cancel-event-button"
                                        disabled={cancelSubmitting}
                                    >
                                        {cancelSubmitting ? 'Cancelling...' : 'Confirm cancellation'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCancellingEvent(null);
                                            resetCancellation({ reason: '' });
                                        }}
                                        disabled={cancelSubmitting}
                                    >
                                        Keep event
                                    </button>
                                </div>
                            </form>
                        )}

                        {eventsLoading ? (
                            <div className="admin-loading">
                                Loading festival events...
                            </div>
                        ) : eventsError ? (
                            <div className="admin-error">{eventsError}</div>
                        ) : filteredEvents.length === 0 ? (
                            <div className="admin-empty">
                                <span>📭</span>
                                <h3>No Events Found</h3>
                                <p>
                                    No events match your current search
                                    or filter settings.
                                </p>
                            </div>
                        ) : (
                            <div className="admin-events-table-wrapper">
                                <table className="admin-events-table">
                                    <thead>
                                        <tr>
                                            <th>Event</th>
                                            <th>Organizer</th>
                                            <th>Format</th>
                                            <th>Fee</th>
                                            <th>Capacity</th>
                                            <th>Status</th>
                                            <th>Actions</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {filteredEvents.map(event => (
                                            <tr key={event._id}>
                                                <td>
                                                    <div className="admin-event-name">
                                                        <strong>{event.title}</strong>
                                                        <span>{event.code}</span>
                                                    </div>
                                                </td>

                                                <td>
                                                    <div className="admin-event-organizer">
                                                        <strong>
                                                            {event.organizer?.name || 'Unknown'}
                                                        </strong>
                                                        <span>
                                                            {event.organizer?.email || 'Not available'}
                                                        </span>
                                                    </div>
                                                </td>

                                                <td>{event.format}</td>

                                                <td>PKR {event.fee}</td>

                                                <td>{event.capacity}</td>

                                                <td>
                                                    <span className={`admin-event-status ${getEventState(event).toLowerCase()}`}>
                                                        {getEventState(event)}
                                                    </span>
                                                </td>

                                                <td>
                                                    <div className="admin-event-actions">
                                                        {(event.canCancel ??
                                                            (event.isPublished && !event.isCancelled)) && (
                                                            <button
                                                                type="button"
                                                                className="admin-cancel-event-button"
                                                                onClick={() => {
                                                                    setCancellingEvent(event);
                                                                    resetCancellation({ reason: '' });
                                                                    setEventsMessage('');
                                                                }}
                                                            >
                                                                Cancel event
                                                            </button>
                                                        )}
                                                        {(event.canDelete ?? !event.isPublished) && (
                                                            <button
                                                                type="button"
                                                                className="admin-delete-event-button"
                                                                onClick={() => handleDeleteEvent(event)}
                                                                disabled={deletingEventId === event._id}
                                                            >
                                                                {deletingEventId === event._id
                                                                    ? 'Deleting...'
                                                                    : 'Delete draft'}
                                                            </button>
                                                        )}
                                                        {event.isCancelled && (
                                                            <span>History preserved</span>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <p className="admin-filter-count">
                            Showing {filteredEvents.length} of {events.length} events
                        </p>

                    </section>

                    {/* VENUE MANAGEMENT */}

                    <section className="admin-events-section">

                        <div className="admin-section-heading">
                            <span>FESTIVAL MANAGEMENT</span>
                            <h2>Venue Management</h2>
                            <p>
                                Create and manage festival venues and
                                their seating capacities.
                            </p>
                        </div>

                        <div className="admin-event-summary">
                            <div>
                                <strong>{venues.length}</strong>
                                <span>Total Venues</span>
                            </div>
                        </div>

                        <form
                            className="admin-config-form"
                            onSubmit={handleVenueSubmit(handleVenueSave)}
                        >
                            <h3>
                                {editingVenueId ? 'Edit Venue' : 'Add New Venue'}
                            </h3>

                            <div className="admin-config-date-grid">

                                <div className="admin-form-group">
                                    <label htmlFor="venueCode">
                                        Venue Code
                                    </label>

                                    <input
                                        id="venueCode"
                                        type="text"
                                        placeholder="e.g. HALL01"
                                        {...registerVenue('code')}
                                    />

                                    {venueFormErrors.code && (
                                        <p className="form-error">
                                            {venueFormErrors.code.message}
                                        </p>
                                    )}
                                </div>

                                <div className="admin-form-group">
                                    <label htmlFor="venueName">
                                        Venue Name
                                    </label>

                                    <input
                                        id="venueName"
                                        type="text"
                                        placeholder="Enter venue name"
                                        {...registerVenue('name')}
                                    />

                                    {venueFormErrors.name && (
                                        <p className="form-error">
                                            {venueFormErrors.name.message}
                                        </p>
                                    )}
                                </div>

                            </div>

                            <div className="admin-form-group">
                                <label htmlFor="venueCapacity">
                                    Seating Capacity
                                </label>

                                <input
                                    id="venueCapacity"
                                    type="number"
                                    min="1"
                                    step="1"
                                    placeholder="Enter total seats"
                                    {...registerVenue('capacity')}
                                />

                                {venueFormErrors.capacity && (
                                    <p className="form-error">
                                        {venueFormErrors.capacity.message}
                                    </p>
                                )}
                            </div>

                            <p className="admin-config-hint">
                                Capacity must be a positive whole number.
                                A workshop needs 1 seat per advertised place;
                                a competition needs 4 seats per team it can
                                admit. Capacity cannot be set below the seats
                                required by existing allocations.
                            </p>

                            {editingVenue && (
                                <div className="admin-venue-preview">
                                    <p>
                                        <strong>Current allocations:</strong>{' '}
                                        {venueAllocations.length === 0
                                            ? 'none'
                                            : venueAllocations.map(allocation =>
                                                `${allocation.eventCode} (${allocation.format}, ` +
                                                `${allocation.advertisedCapacity} ${allocation.capacityUnit}, ` +
                                                `${allocation.requiredSeats} seats required)`
                                              ).join('; ')}
                                    </p>
                                    <p>
                                        <strong>Minimum capacity:</strong>{' '}
                                        {editingVenue.minimumCapacity ?? 1} seats
                                    </p>
                                    {allocationsAtRisk.length > 0 && (
                                        <p className="form-error">
                                            Warning: {proposedCapacity} seats would not fit{' '}
                                            {allocationsAtRisk.map(allocation =>
                                                `${allocation.eventCode} (${allocation.requiredSeats} seats required)`
                                            ).join(', ')}. The server will reject this change.
                                        </p>
                                    )}
                                </div>
                            )}

                            {venuesError && (
                                <p className="form-error" style={{ whiteSpace: 'pre-line' }}>
                                    {venuesError}
                                </p>
                            )}

                            {venueMessage && (
                                <p className="form-success">
                                    {venueMessage}
                                </p>
                            )}

                            <div className="admin-venue-actions">
                                <button
                                    type="submit"
                                    className="admin-save-button"
                                    disabled={venueSubmitting}
                                >
                                    {venueSubmitting
                                        ? 'Saving Venue...'
                                        : editingVenueId
                                            ? 'Update Venue'
                                            : 'Create Venue'}
                                </button>

                                {editingVenueId && (
                                    <button
                                        type="button"
                                        className="admin-delete-event-button"
                                        onClick={handleCancelVenueEdit}
                                        disabled={venueSubmitting}
                                    >
                                        Cancel Edit
                                    </button>
                                )}
                            </div>
                        </form>

                        <div className="admin-section-heading">
                            <h3>Existing Venues</h3>
                        </div>

                        {venuesLoading ? (
                            <div className="admin-loading">
                                Loading venues...
                            </div>
                        ) : venuesError && venues.length === 0 ? (
                            <div className="admin-error">
                                {venuesError}
                            </div>
                        ) : venues.length === 0 ? (
                            <div className="admin-empty">
                                <span>🏢</span>
                                <h3>No Venues Found</h3>
                                <p>
                                    Create your first festival venue using
                                    the form above.
                                </p>
                            </div>
                        ) : (
                            <div className="admin-events-table-wrapper">
                                <table className="admin-events-table">
                                    <thead>
                                        <tr>
                                            <th>Venue Code</th>
                                            <th>Venue Name</th>
                                            <th>Seating Capacity</th>
                                            <th>Allocations (seats required)</th>
                                            <th>Actions</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {venues.map(venue => (
                                            <tr key={venue._id}>
                                                <td>
                                                    <strong>{venue.code}</strong>
                                                </td>

                                                <td>{venue.name}</td>

                                                <td>
                                                    {venue.capacity} seats
                                                    <br />
                                                    <small>
                                                        Minimum {venue.minimumCapacity ?? 1} seats
                                                    </small>
                                                </td>

                                                <td>
                                                    {(venue.allocations || []).length === 0
                                                        ? 'None'
                                                        : venue.allocations.map(allocation => (
                                                            <div key={allocation.eventId}>
                                                                {allocation.eventCode} — {allocation.format},{' '}
                                                                Day {allocation.festivalDay},{' '}
                                                                {allocation.requiredSeats} seats required
                                                            </div>
                                                        ))}
                                                </td>

                                                <td>
                                                    <div className="admin-venue-actions">
                                                        <button
                                                            type="button"
                                                            className="admin-venue-edit-button"
                                                            onClick={() => handleEditVenue(venue)}
                                                            disabled={venueSubmitting || deletingVenueId === venue._id}
                                                        >
                                                            Edit
                                                        </button>

                                                        <button
                                                            type="button"
                                                            className="admin-delete-event-button"
                                                            onClick={() => handleDeleteVenue(venue)}
                                                            disabled={deletingVenueId === venue._id || venueSubmitting}
                                                        >
                                                            {deletingVenueId === venue._id
                                                                ? 'Deleting...'
                                                                : 'Delete'}
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                    </section>

                    {/* QUICK MANAGEMENT LINKS */}

                    <section className="admin-quick-links">
                        <div className="admin-section-heading">
                            <span>QUICK ACCESS</span>
                            <h2>Management Tools</h2>
                            <p>
                                Access your main administration sections.
                            </p>
                        </div>

                        <div className="admin-quick-grid">
                            <Link to="/admin/users" className="admin-quick-card">
                                <span>👥</span>
                                <div>
                                    <h3>User Management</h3>
                                    <p>Create and manage organizer and judge accounts.</p>
                                </div>
                                <strong>→</strong>
                            </Link>

                            <Link to="/admin/payments" className="admin-quick-card">
                                <span>💳</span>
                                <div>
                                    <h3>Payment Review</h3>
                                    <p>Review, verify, and reject participant payment submissions.</p>
                                </div>
                                <strong>→</strong>
                            </Link>

                            <Link to="/admin/refunds" className="admin-quick-card">
                                <span>↩️</span>
                                <div>
                                    <h3>Refunds</h3>
                                    <p>View refund entitlements and record installments.</p>
                                </div>
                                <strong>→</strong>
                            </Link>

                            <Link to="/admin/appeals" className="admin-quick-card">
                                <span>⚖️</span>
                                <div>
                                    <h3>Appeals</h3>
                                    <p>Review team appeals and rule on disputed criterion averages.</p>
                                </div>
                                <strong>→</strong>
                            </Link>

                            <Link to="/admin/reports" className="admin-quick-card">
                                <span>📊</span>
                                <div>
                                    <h3>Financial Reports</h3>
                                    <p>Entries, verified receipts, refunds and statement history by organizer and event.</p>
                                </div>
                                <strong>→</strong>
                            </Link>

                            <Link to="/admin/audit" className="admin-quick-card">
                                <span>🧾</span>
                                <div>
                                    <h3>Audit Log</h3>
                                    <p>Trace who changed what, including system actions, in festival time.</p>
                                </div>
                                <strong>→</strong>
                            </Link>
                        </div>
                    </section>

                    {/* FESTIVAL CLOCK */}

                    <section className="admin-account admin-clock-section">
                        <div className="admin-section-heading">
                            <span>TIME CONTROL</span>
                            <h2>Festival Clock</h2>
                            <p>
                                Monitor and manually advance the simulated
                                festival date and time.
                            </p>
                        </div>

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

                        <form
                            className="admin-clock-form"
                            onSubmit={handleAdvanceClock}
                        >
                            <label htmlFor="festivalClockInput">
                                Advance Festival Date & Time
                            </label>

                            <input
                                id="festivalClockInput"
                                type="datetime-local"
                                step="60"
                                value={clockInput}
                                onChange={(e) => setClockInput(e.target.value)}
                                required
                            />

                            {clockError && (
                                <p className="form-error">{clockError}</p>
                            )}

                            {clockMessage && (
                                <p className="form-success">{clockMessage}</p>
                            )}

                            <button
                                type="submit"
                                className="admin-save-button"
                                disabled={clockSubmitting}
                            >
                                {clockSubmitting
                                    ? 'Advancing Clock...'
                                    : 'Advance Festival Clock'}
                            </button>
                        </form>
                    </section>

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
                                    <p className="form-error">{configError}</p>
                                )}

                                {configMessage && (
                                    <p className="form-success">{configMessage}</p>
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

                            <div>
                                <span>Administrators</span>
                                <strong>{adminCount}</strong>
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