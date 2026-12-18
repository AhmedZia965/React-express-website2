
import { useState, useEffect, useCallback } from 'react';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    getOrganizerEvents,
    getEventWaitingList
} from '../../Services/OrganizerApi/organizerService';

import './WaitingList.css';

const formatDate = date => {
    if (!date) return 'Not available';

    return new Date(date).toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Karachi'
    });
};

const WaitingList = () => {
    const [events, setEvents] = useState([]);
    const [selectedEventId, setSelectedEventId] = useState('');

    const [eventData, setEventData] = useState(null);
    const [waitingList, setWaitingList] = useState([]);
    const [queueSize, setQueueSize] = useState(0);

    const [loadingEvents, setLoadingEvents] = useState(true);
    const [loadingList, setLoadingList] = useState(false);
    const [error, setError] = useState('');

    const fetchEvents = useCallback(async () => {
        try {
            setLoadingEvents(true);
            setError('');

            const response = await getOrganizerEvents();
            const organizerEvents = response.events || [];

            setEvents(organizerEvents);

            if (organizerEvents.length > 0) {
                setSelectedEventId(currentId => {
                    const exists = organizerEvents.some(
                        event => event._id === currentId
                    );

                    return exists ? currentId : organizerEvents[0]._id;
                });
            } else {
                setSelectedEventId('');
                setEventData(null);
                setWaitingList([]);
                setQueueSize(0);
            }
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your events.'
            );
        } finally {
            setLoadingEvents(false);
        }
    }, []);

    const fetchWaitingList = useCallback(async () => {
        if (!selectedEventId) return;

        try {
            setLoadingList(true);
            setError('');

            const response = await getEventWaitingList(selectedEventId);

            setEventData(response.event || null);
            setWaitingList(response.waitingList || []);
            setQueueSize(response.queueSize || 0);
        } catch (err) {
            setEventData(null);
            setWaitingList([]);
            setQueueSize(0);

            setError(
                err.response?.data?.message ||
                'Failed to load the waiting list.'
            );
        } finally {
            setLoadingList(false);
        }
    }, [selectedEventId]);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    useEffect(() => {
        if (selectedEventId) {
            fetchWaitingList();
        }
    }, [selectedEventId, fetchWaitingList]);

    const renderMember = (member, index, captainId) => {
        if (!member) return null;

        const isCaptain =
            member._id?.toString() === captainId?.toString();

        return (
            <div
                className="waiting-list-member"
                key={member._id || index}
            >
                <div className="waiting-list-member-info">
                    <strong>
                        {member.name || 'Unknown Participant'}
                    </strong>

                    <span>
                        {member.email || 'No email available'}
                    </span>
                </div>

                <div className="waiting-list-member-meta">
                    <span>
                        Division: {member.division || 'Not available'}
                    </span>

                    {isCaptain && (
                        <span className="waiting-list-captain">
                            Captain
                        </span>
                    )}
                </div>
            </div>
        );
    };

    const renderWaitingEntry = item => {
        const entry = item.entry;

        const captainId =
            entry.captain?._id || entry.captain;

        const members = entry.entryType === 'Team'
            ? entry.members || []
            : [{ participant: entry.participant }];

        return (
            <article
                className="waiting-list-entry"
                key={entry._id}
            >
                <div className="waiting-list-entry-header">
                    <div className="waiting-list-position">
                        <span>Queue Position</span>
                        <strong>#{item.position}</strong>
                    </div>

                    <div className="waiting-list-entry-title">
                        <span className="waiting-list-entry-id">
                            Entry ID: {entry._id}
                        </span>

                        <h3>
                            {entry.entryType === 'Team'
                                ? entry.teamName || 'Unnamed Team'
                                : entry.participant?.name ||
                                  'Individual Participant'}
                        </h3>

                        <span className="waiting-list-entry-type">
                            {entry.entryType}
                        </span>
                    </div>

                    <span
                        className={`waiting-list-eligibility ${
                            item.isBlocked ? 'blocked' : 'eligible'
                        }`}
                    >
                        {item.isBlocked ? 'Blocked' : 'Eligible'}
                    </span>
                </div>

                <div className="waiting-list-entry-details">
                    <div>
                        <span>Submission Division</span>
                        <strong>
                            {item.submissionDivision || 'Not available'}
                        </strong>
                    </div>

                    <div>
                        <span>Submitted At</span>
                        <strong>{formatDate(item.submittedAt)}</strong>
                    </div>

                    <div>
                        <span>Entry Status</span>
                        <strong>{entry.status}</strong>
                    </div>

                    <div>
                        <span>Roster Size</span>
                        <strong>{members.length}</strong>
                    </div>
                </div>

                <div className="waiting-list-roster">
                    <h4>
                        {entry.entryType === 'Team'
                            ? 'Team Members'
                            : 'Participant'}
                    </h4>

                    {members.map((member, index) =>
                        renderMember(
                            member.participant,
                            index,
                            captainId
                        )
                    )}
                </div>

                {item.isBlocked && item.blockingMembers?.length > 0 && (
                    <div className="waiting-list-blocked-details">
                        <div>
                            <strong>Confirmation Blocked</strong>

                            <p>
                                The following member(s) have already
                                reached the maximum of five confirmed
                                festival entries.
                            </p>
                        </div>

                        {item.blockingMembers.map(blocked => (
                            <div
                                className="waiting-list-blocked-member"
                                key={blocked.participant?._id}
                            >
                                <div>
                                    <strong>
                                        {blocked.participant?.name ||
                                            'Unknown Participant'}
                                    </strong>

                                    <span>
                                        {blocked.participant?.email || ''}
                                    </span>
                                </div>

                                <span>
                                    {blocked.confirmedEntries} / 5 confirmed
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                {!item.isBlocked && (
                    <div className="waiting-list-eligible-message">
                        This entry currently has no member blocking
                        confirmation due to the five-entry limit.
                    </div>
                )}
            </article>
        );
    };

    return (
        <>
            <Navbar />

            <main className="waiting-list-page">
                <div className="waiting-list-container">

                    <div className="waiting-list-header">
                        <div>
                            <h1>Event Waiting List</h1>

                            <p>
                                View the ordered queue, participant
                                eligibility and available event capacity.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                fetchEvents();
                                fetchWaitingList();
                            }}
                            disabled={loadingEvents || loadingList}
                        >
                            Refresh
                        </button>
                    </div>

                    {error && (
                        <div className="waiting-list-message error">
                            {error}
                        </div>
                    )}

                    {loadingEvents ? (
                        <div className="waiting-list-empty">
                            Loading your events...
                        </div>
                    ) : events.length === 0 ? (
                        <div className="waiting-list-empty">
                            <h3>No Events Found</h3>

                            <p>
                                You have not created any events yet.
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="waiting-list-selector">
                                <label htmlFor="waitingEventSelect">
                                    Select Event
                                </label>

                                <select
                                    id="waitingEventSelect"
                                    value={selectedEventId}
                                    onChange={event =>
                                        setSelectedEventId(event.target.value)
                                    }
                                >
                                    {events.map(event => (
                                        <option
                                            key={event._id}
                                            value={event._id}
                                        >
                                            {event.code} - {event.title}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {loadingList ? (
                                <div className="waiting-list-empty">
                                    Loading waiting list...
                                </div>
                            ) : eventData && (
                                <>
                                    <section className="waiting-list-event-overview">
                                        <div className="waiting-list-event-heading">
                                            <div>
                                                <span>{eventData.code}</span>

                                                <h2>{eventData.title}</h2>
                                            </div>

                                            <div className="waiting-list-queue-total">
                                                <span>Queue Size</span>
                                                <strong>{queueSize}</strong>
                                            </div>
                                        </div>

                                        <div className="waiting-list-stats">
                                            <div>
                                                <span>Capacity</span>
                                                <strong>
                                                    {eventData.capacity}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Occupied Places</span>
                                                <strong>
                                                    {eventData.occupiedPlaces}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Vacancies</span>
                                                <strong>
                                                    {eventData.vacancies}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Waiting Entries</span>
                                                <strong>{queueSize}</strong>
                                            </div>
                                        </div>
                                    </section>

                                    <section className="waiting-list-priority-info">
                                        <h3>Queue Priority Rules</h3>

                                        <p>
                                            Entries are displayed according
                                            to the festival division priority:
                                        </p>

                                        <div className="waiting-list-priority-order">
                                            <span>1. Division B</span>
                                            <span>2. Division A</span>
                                            <span>3. Division C</span>
                                        </div>

                                        <p>
                                            Within the same division, earlier
                                            submissions receive priority.
                                            Blocked entries retain their
                                            position in the queue.
                                        </p>
                                    </section>

                                    <section className="waiting-list-entries-section">
                                        <div className="waiting-list-section-heading">
                                            <h2>Waiting Queue</h2>

                                            <span>
                                                {waitingList.length} entries
                                            </span>
                                        </div>

                                        {waitingList.length === 0 ? (
                                            <div className="waiting-list-empty">
                                                <h3>No Waiting Entries</h3>

                                                <p>
                                                    There are currently no
                                                    entries in this event's
                                                    waiting list.
                                                </p>
                                            </div>
                                        ) : (
                                            waitingList.map(renderWaitingEntry)
                                        )}
                                    </section>
                                </>
                            )}
                        </>
                    )}
                </div>
            </main>

            <Footer />
        </>
    );
};

export default WaitingList;
