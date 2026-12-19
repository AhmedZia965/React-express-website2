
import { useState, useEffect, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    createEvent,
    getOrganizerEvents,
    publishEvent,
    unpublishEvent
} from '../../Services/OrganizerApi/organizerService';

import './ManageEvents.css';

const eventSchema = z.object({
    code: z.string()
        .trim()
        .min(1, 'Event code is required.')
        .regex(/^[A-Za-z0-9]+$/, 'Only letters and numbers are allowed.'),

    title: z.string()
        .trim()
        .min(3, 'Title must contain at least 3 characters.')
        .max(100, 'Title cannot exceed 100 characters.'),

    description: z.string()
        .trim()
        .min(10, 'Description must contain at least 10 characters.'),

    format: z.enum(['Workshop', 'Competition'], {
        errorMap: () => ({ message: 'Please select an event format.' })
    }),

    capacity: z.coerce.number()
        .int('Capacity must be a whole number.')
        .min(1, 'Minimum capacity is 1.')
        .max(24, 'Maximum capacity is 24.'),

    fee: z.coerce.number()
        .int('Fee must be a whole number.')
        .min(0, 'Fee cannot be negative.')
        .max(5000, 'Maximum fee is PKR 5000.'),

    openingTime: z.string()
        .min(1, 'Opening time is required.')
        .regex(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
            'Please enter a valid opening date and time.'
        ),

    closingTime: z.string()
        .min(1, 'Closing time is required.')
        .regex(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
            'Please enter a valid closing date and time.'
        )
}).refine(
    data => {
        const opening = new Date(`${data.openingTime}:00+05:00`);
        const closing = new Date(`${data.closingTime}:00+05:00`);

        return (
            !Number.isNaN(opening.getTime()) &&
            !Number.isNaN(closing.getTime()) &&
            closing > opening
        );
    },
    {
        message: 'Closing time must be after opening time.',
        path: ['closingTime']
    }
);

function ManageEvents() {
    const [showForm, setShowForm] = useState(false);
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [updatingEventId, setUpdatingEventId] = useState(null);

    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(eventSchema),
        defaultValues: {
            code: '',
            title: '',
            description: '',
            format: '',
            capacity: '',
            fee: '',
            openingTime: '',
            closingTime: ''
        }
    });

    // Fetch Organizer Events
    const fetchEvents = useCallback(async () => {
        try {
            setLoading(true);

            const response = await getOrganizerEvents();

            if (response.success) {
                setEvents(response.events || []);
            } else {
                setMessage(
                    response.message || 'Failed to load events.'
                );
                setMessageType('error');
            }
        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Failed to load events.'
            );
            setMessageType('error');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    // Create Event
    const onSubmit = async (data) => {
        try {
            setSubmitting(true);
            setMessage('');

            const response = await createEvent({
                ...data,
                code: data.code.trim().toUpperCase(),
                title: data.title.trim(),
                description: data.description.trim(),

                // Convert Pakistan Standard Time to UTC
                openingTime: new Date(
                    `${data.openingTime}:00+05:00`
                ).toISOString(),

                closingTime: new Date(
                    `${data.closingTime}:00+05:00`
                ).toISOString()
            });

            if (response.success) {
                setMessage(
                    response.message || 'Event created successfully.'
                );
                setMessageType('success');

                reset();
                setShowForm(false);

                await fetchEvents();
            } else {
                setMessage(
                    response.message || 'Failed to create event.'
                );
                setMessageType('error');
            }
        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Failed to create event.'
            );
            setMessageType('error');
        } finally {
            setSubmitting(false);
        }
    };

    // Publish Event
    const handlePublish = async (eventId) => {
        try {
            setUpdatingEventId(eventId);
            setMessage('');

            const response = await publishEvent(eventId);

            if (response.success) {
                setMessage(
                    response.message || 'Event published successfully.'
                );
                setMessageType('success');

                await fetchEvents();
            } else {
                setMessage(
                    response.message || 'Failed to publish event.'
                );
                setMessageType('error');
            }
        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Failed to publish event.'
            );
            setMessageType('error');
        } finally {
            setUpdatingEventId(null);
        }
    };

    // Unpublish Event
    const handleUnpublish = async (eventId) => {
        try {
            setUpdatingEventId(eventId);
            setMessage('');

            const response = await unpublishEvent(eventId);

            if (response.success) {
                setMessage(
                    response.message || 'Event unpublished successfully.'
                );
                setMessageType('success');

                await fetchEvents();
            } else {
                setMessage(
                    response.message || 'Failed to unpublish event.'
                );
                setMessageType('error');
            }
        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Failed to unpublish event.'
            );
            setMessageType('error');
        } finally {
            setUpdatingEventId(null);
        }
    };

    return (
        <>
            <Navbar />

            <main className="manage-events-page">

                {/* Header */}
                <section className="manage-events-header">
                    <div>
                        <span className="manage-events-label">
                            ORGANIZER PORTAL
                        </span>

                        <h1>Manage Events</h1>

                        <p>
                            Create and manage your University Technology
                            Festival events.
                        </p>
                    </div>

                    <button
                        type="button"
                        className="create-event-button"
                        onClick={() => setShowForm(!showForm)}
                        disabled={submitting}
                    >
                        {showForm ? 'Close Form' : '+ Create Event'}
                    </button>
                </section>

                {/* Create Event Form */}
                {showForm && (
                    <section className="event-form-section">
                        <h2>Create New Event</h2>

                        <p>
                            Fill in the details below to create a new draft event.
                            All event times use Pakistan Standard Time (PKT).
                        </p>

                        <form onSubmit={handleSubmit(onSubmit)}>

                            <div className="event-form-grid">

                                <div className="event-form-group">
                                    <label>Event Code</label>

                                    <input
                                        type="text"
                                        placeholder="e.g. TECH101"
                                        {...register('code')}
                                    />

                                    {errors.code && (
                                        <span className="form-error">
                                            {errors.code.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group">
                                    <label>Event Title</label>

                                    <input
                                        type="text"
                                        placeholder="Enter event title"
                                        {...register('title')}
                                    />

                                    {errors.title && (
                                        <span className="form-error">
                                            {errors.title.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group">
                                    <label>Event Format</label>

                                    <select {...register('format')}>
                                        <option value="">Select format</option>
                                        <option value="Workshop">Workshop</option>
                                        <option value="Competition">Competition</option>
                                    </select>

                                    {errors.format && (
                                        <span className="form-error">
                                            {errors.format.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group">
                                    <label>Capacity (1–24)</label>

                                    <input
                                        type="number"
                                        min="1"
                                        max="24"
                                        placeholder="Enter capacity"
                                        {...register('capacity')}
                                    />

                                    {errors.capacity && (
                                        <span className="form-error">
                                            {errors.capacity.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group">
                                    <label>Registration Fee (PKR)</label>

                                    <input
                                        type="number"
                                        min="0"
                                        max="5000"
                                        placeholder="Enter fee"
                                        {...register('fee')}
                                    />

                                    {errors.fee && (
                                        <span className="form-error">
                                            {errors.fee.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group">
                                    <label>Opening Date & Time (PKT)</label>

                                    <input
                                        type="datetime-local"
                                        {...register('openingTime')}
                                    />

                                    {errors.openingTime && (
                                        <span className="form-error">
                                            {errors.openingTime.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group">
                                    <label>Closing Date & Time (PKT)</label>

                                    <input
                                        type="datetime-local"
                                        {...register('closingTime')}
                                    />

                                    {errors.closingTime && (
                                        <span className="form-error">
                                            {errors.closingTime.message}
                                        </span>
                                    )}
                                </div>

                                <div className="event-form-group full-width">
                                    <label>Event Description</label>

                                    <textarea
                                        rows="5"
                                        placeholder="Describe your event..."
                                        {...register('description')}
                                    />

                                    {errors.description && (
                                        <span className="form-error">
                                            {errors.description.message}
                                        </span>
                                    )}
                                </div>

                            </div>

                            <button
                                type="submit"
                                className="create-event-button"
                                disabled={submitting}
                            >
                                {submitting ? 'Creating...' : 'Create Event'}
                            </button>

                        </form>
                    </section>
                )}

                {/* Success and Error Messages */}
                {message && (
                    <div className={`event-message ${messageType}`}>
                        {message}
                    </div>
                )}

                {/* Events List */}
                <section className="manage-events-content">

                    <div className="manage-events-heading">
                        <h2>Your Events</h2>

                        <p>
                            View and manage the events you have created.
                        </p>
                    </div>

                    {loading ? (
                        <p>Loading your events...</p>
                    ) : events.length === 0 ? (
                        <div className="manage-events-empty">
                            <div className="manage-events-empty-icon">
                                📅
                            </div>

                            <h3>No Events Available</h3>

                            <p>
                                Your created events will appear here once
                                you create them.
                            </p>

                            <button
                                type="button"
                                className="empty-create-button"
                                onClick={() => setShowForm(true)}
                            >
                                + Create Your First Event
                            </button>
                        </div>
                    ) : (
                        <div className="organizer-events-list">

                            {events.map(event => (
                                <div
                                    className="organizer-event-card"
                                    key={event._id}
                                >
                                    <h3>{event.title}</h3>

                                    <p>
                                        <strong>Code:</strong> {event.code}
                                    </p>

                                    <p>
                                        <strong>Format:</strong> {event.format}
                                    </p>

                                    <p>
                                        <strong>Capacity:</strong> {event.capacity}
                                    </p>

                                    <p>
                                        <strong>Fee:</strong> PKR {event.fee}
                                    </p>

                                    <p>
                                        <strong>Opening:</strong>{' '}
                                        {new Date(event.openingTime).toLocaleString(
                                            'en-PK',
                                            {
                                                timeZone: 'Asia/Karachi'
                                            }
                                        )}
                                    </p>

                                    <p>
                                        <strong>Closing:</strong>{' '}
                                        {new Date(event.closingTime).toLocaleString(
                                            'en-PK',
                                            {
                                                timeZone: 'Asia/Karachi'
                                            }
                                        )}
                                    </p>

                                    <span
                                        className={`event-status ${
                                            event.isCancelled
                                                ? 'cancelled'
                                                : event.isPublished ? 'published' : 'draft'
                                        }`}
                                    >
                                        {event.isCancelled
                                            ? 'Cancelled'
                                            : event.isPublished ? 'Published' : 'Draft'}
                                    </span>

                                    {/* Publish / Unpublish / Schedule Actions */}
                                    <div className="event-actions">
                                        {event.isCancelled ? (
                                            <span>
                                                Cancelled — history preserved; this
                                                event cannot be reopened.
                                            </span>
                                        ) : (
                                        <>

                                        {!event.isPublished ? (
                                            <button
                                                type="button"
                                                className="publish-event-button"
                                                onClick={() => handlePublish(event._id)}
                                                disabled={updatingEventId !== null}
                                            >
                                                {updatingEventId === event._id
                                                    ? 'Processing...'
                                                    : 'Publish'}
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className="unpublish-event-button"
                                                onClick={() => handleUnpublish(event._id)}
                                                disabled={updatingEventId !== null}
                                            >
                                                {updatingEventId === event._id
                                                    ? 'Processing...'
                                                    : 'Unpublish'}
                                            </button>
                                        )}

                                        <Link
                                            to={`/organizer/events/${event._id}/schedule`}
                                            className="schedule-event-button"
                                        >
                                            {event.isScheduled
                                                ? 'View / Reschedule'
                                                : 'Schedule Event'}
                                        </Link>

                                        <Link
                                            to={`/organizer/events/${event._id}/attendance`}
                                            className="schedule-event-button"
                                        >
                                            Attendance
                                            {event.attendanceStatus === 'Finalized' ||
                                            event.attendanceFinalized
                                                ? ' (Finalized)'
                                                : event.attendanceStatus === 'Open' ||
                                                  event.attendanceOpened
                                                  ? ' (Open)'
                                                  : ''}
                                        </Link>

                                        <Link
                                            to={`/organizer/events/${event._id}/entries`}
                                            className="schedule-event-button"
                                        >
                                            Entries
                                        </Link>

                                        <Link
                                            to={`/organizer/events/${event._id}/waiting-list`}
                                            className="schedule-event-button"
                                        >
                                            Waiting List
                                        </Link>

                                        <Link
                                            to={`/organizer/events/${event._id}/withdraw`}
                                            className="schedule-event-button"
                                        >
                                            Withdraw Entry
                                        </Link>

                                        {event.format === 'Competition' && (
                                            <Link
                                                to={`/results?eventId=${event._id}`}
                                                className="schedule-event-button"
                                            >
                                                Public Results
                                            </Link>
                                        )}
                                        </>
                                        )}

                                    </div>
                                </div>
                            ))}

                        </div>
                    )}

                    <div className="manage-events-back">
                        <Link to="/organizer">
                            ← Back to Dashboard
                        </Link>
                    </div>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default ManageEvents;
