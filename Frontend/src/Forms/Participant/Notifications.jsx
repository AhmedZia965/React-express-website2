import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import {
    getMyNotifications,
    markNotificationRead
} from '../../Services/ParticipantApi/participantService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Notifications.css';

function formatDate(date) {
    if (!date) return '';
    return new Date(date).toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

function Notifications() {
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [markingId, setMarkingId] = useState(null);

    const fetchNotifications = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await getMyNotifications();
            setNotifications(data.notifications || []);
            setUnreadCount(data.unreadCount || 0);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to retrieve your notifications.'
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchNotifications();
    }, [fetchNotifications]);

    const handleMarkRead = async (notification) => {
        setMarkingId(notification._id);
        try {
            await markNotificationRead(notification._id);
            setNotifications((current) => current.map((item) =>
                item._id === notification._id
                    ? { ...item, isRead: true }
                    : item
            ));
            setUnreadCount((count) => Math.max(0, count - 1));
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to update notification.'
            );
        } finally {
            setMarkingId(null);
        }
    };

    const handleMarkAllRead = async () => {
        const unread = notifications.filter((item) => !item.isRead);
        for (const notification of unread) {
            // Sequential: each call is idempotent server-side.
            await handleMarkRead(notification);
        }
    };

    return (
        <>
            <Navbar />
            <main className="notifications-page">
                <div className="notifications-header">
                    <div>
                        <h1>Notifications</h1>
                        <p>
                            Schedule, payment, refund, withdrawal and
                            cancellation updates for your entries.
                            {unreadCount > 0
                                ? ` ${unreadCount} unread.`
                                : ' All caught up.'}
                        </p>
                    </div>
                    <div className="notifications-actions">
                        {unreadCount > 0 && (
                            <button type="button" onClick={handleMarkAllRead}>
                                Mark all read
                            </button>
                        )}
                        <Link to="/participant/invoices">My statements</Link>
                        <Link to="/participant/schedule">My schedule</Link>
                    </div>
                </div>

                {error && <div className="notifications-error">{error}</div>}

                {loading ? (
                    <p>Loading notifications…</p>
                ) : notifications.length === 0 ? (
                    <p>No notifications yet.</p>
                ) : (
                    <ul className="notifications-list">
                        {notifications.map((notification) => (
                            <li
                                key={notification._id}
                                className={notification.isRead
                                    ? 'notification-item read'
                                    : 'notification-item unread'}
                            >
                                <div className="notification-body">
                                    <strong>{notification.title}</strong>
                                    <p>{notification.message}</p>
                                    <span>
                                        {notification.eventCode
                                            ? `${notification.eventCode} · `
                                            : ''}
                                        {formatDate(
                                            notification.occurredAt ||
                                            notification.createdAt
                                        )}
                                        {!notification.isRead && ' · Unread'}
                                    </span>
                                </div>
                                {!notification.isRead && (
                                    <button
                                        type="button"
                                        disabled={markingId === notification._id}
                                        onClick={() => handleMarkRead(notification)}
                                    >
                                        Mark read
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </main>
            <Footer />
        </>
    );
}

export default Notifications;
