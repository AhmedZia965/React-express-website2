
import { useState, useEffect, useCallback } from 'react';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    getOrganizerEvents,
    getEventEntries
} from '../../Services/OrganizerApi/organizerService';

import './EventEntries.css';

const formatDate = date => {
    if (!date) return 'Not available';

    return new Date(date).toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Karachi'
    });
};

const getStatusClass = status => {
    return status?.toLowerCase() || 'unknown';
};

const EventEntries = () => {
    const [events, setEvents] = useState([]);
    const [selectedEventId, setSelectedEventId] = useState('');
    const [eventData, setEventData] = useState(null);
    const [summary, setSummary] = useState(null);
    const [entries, setEntries] = useState([]);

    const [loadingEvents, setLoadingEvents] = useState(true);
    const [loadingEntries, setLoadingEntries] = useState(false);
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
                    const stillExists = organizerEvents.some(
                        event => event._id === currentId
                    );

                    return stillExists
                        ? currentId
                        : organizerEvents[0]._id;
                });
            } else {
                setSelectedEventId('');
                setEventData(null);
                setSummary(null);
                setEntries([]);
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

    const fetchEntries = useCallback(async () => {
        if (!selectedEventId) return;

        try {
            setLoadingEntries(true);
            setError('');

            const response = await getEventEntries(selectedEventId);

            setEventData(response.event || null);
            setSummary(response.summary || null);
            setEntries(response.entries || []);
        } catch (err) {
            setEventData(null);
            setSummary(null);
            setEntries([]);

            setError(
                err.response?.data?.message ||
                'Failed to load event entries.'
            );
        } finally {
            setLoadingEntries(false);
        }
    }, [selectedEventId]);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    useEffect(() => {
        if (selectedEventId) {
            fetchEntries();
        }
    }, [selectedEventId, fetchEntries]);

    const renderMember = (member, index, captainId) => {
        if (!member) return null;

        const isCaptain =
            member._id?.toString() === captainId?.toString();

        return (
            <div className="event-entry-member" key={member._id || index}>
                <div>
                    <strong>{member.name || 'Unknown Participant'}</strong>
                    <span>{member.email || 'No email available'}</span>
                </div>

                <div className="event-entry-member-meta">
                    <span>{member.division || 'No division'}</span>

                    {isCaptain && (
                        <span className="event-entry-captain">
                            Captain
                        </span>
                    )}
                </div>
            </div>
        );
    };

    const renderEntry = ({ entry, isBlocked, blockingMembers }) => {
        const captainId =
            entry.captain?._id || entry.captain;

        const currentMembers = entry.entryType === 'Team'
            ? entry.members || []
            : [{
                participant: entry.participant
            }];

        const originalMembers = entry.entryType === 'Team'
            ? entry.originalMembers || []
            : [];

        return (
            <article className="event-entry-card" key={entry._id}>
                <div className="event-entry-card-header">
                    <div>
                        <span className="event-entry-id">
                            Entry ID: {entry._id}
                        </span>

                        <h3>
                            {entry.entryType === 'Team'
                                ? entry.teamName
                                : entry.participant?.name || 'Individual Entry'}
                        </h3>
                    </div>

                    <span
                        className={`event-entry-status ${getStatusClass(entry.status)}`}
                    >
                        {entry.status}
                    </span>
                </div>

                <div className="event-entry-details">
                    <div>
                        <span>Entry Type</span>
                        <strong>{entry.entryType}</strong>
                    </div>

                    <div>
                        <span>Division</span>
                        <strong>
                            {entry.submissionDivision || 'Not available'}
                        </strong>
                    </div>

                    <div>
                        <span>Submitted At</span>
                        <strong>{formatDate(entry.submittedAt)}</strong>
                    </div>

                    <div>
                        <span>Confirmed At</span>
                        <strong>
                            {entry.confirmedAt
                                ? formatDate(entry.confirmedAt)
                                : 'Not confirmed'}
                        </strong>
                    </div>

                    <div>
                        <span>Registration Date</span>
                        <strong>{formatDate(entry.registrationDate)}</strong>
                    </div>
                </div>

                {entry.entryType === 'Team' && (
                    <div className="event-entry-roster">
                        <h4>Current Team Roster</h4>

                        {currentMembers.map((member, index) =>
                            renderMember(
                                member.participant,
                                index,
                                captainId
                            )
                        )}

                        {originalMembers.length > 0 && (
                            <details className="event-entry-original">
                                <summary>View Original Submitted Roster</summary>

                                {originalMembers.map((member, index) =>
                                    renderMember(
                                        member.participant,
                                        index,
                                        entry.originalCaptain?._id ||
                                            entry.originalCaptain
                                    )
                                )}
                            </details>
                        )}
                    </div>
                )}

                {entry.entryType === 'Individual' && (
                    <div className="event-entry-participant">
                        <h4>Participant Details</h4>

                        {renderMember(
                            entry.participant,
                            0,
                            entry.participant?._id
                        )}
                    </div>
                )}

                {isBlocked && blockingMembers?.length > 0 && (
                    <div className="event-entry-blocked">
                        <strong>Eligibility Blocked</strong>

                        <p>
                            This waiting-list entry contains member(s)
                            who have reached the maximum of five
                            confirmed festival entries.
                        </p>

                        {blockingMembers.map(blocked => (
                            <div
                                className="event-entry-blocked-member"
                                key={blocked.participant?._id}
                            >
                                <span>
                                    {blocked.participant?.name || 'Unknown'}
                                </span>

                                <span>
                                    {blocked.confirmedEntries} confirmed entries
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                {entry.status === 'Withdrawn' && (
                    <div className="event-entry-history">
                        <strong>Withdrawal Information</strong>

                        <p>
                            Withdrawn at: {formatDate(entry.withdrawnAt)}
                        </p>

                        {entry.withdrawalReason && (
                            <p>
                                Reason: {entry.withdrawalReason}
                            </p>
                        )}
                    </div>
                )}

                {entry.status === 'Expired' && (
                    <div className="event-entry-history">
                        <strong>Entry Expired</strong>

                        <p>
                            Expired at: {formatDate(entry.expiredAt)}
                        </p>
                    </div>
                )}
            </article>
        );
    };

    return (
        <>
            <Navbar />

            <main className="event-entries-page">
                <div className="event-entries-container">

                    <div className="event-entries-header">
                        <div>
                            <h1>Event Entries</h1>

                            <p>
                                Review registrations, team rosters,
                                vacancies and waiting-list eligibility
                                for your events.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                fetchEvents();
                                fetchEntries();
                            }}
                            disabled={loadingEvents || loadingEntries}
                        >
                            Refresh
                        </button>
                    </div>

                    {error && (
                        <div className="event-entries-message error">
                            {error}
                        </div>
                    )}

                    {loadingEvents ? (
                        <div className="event-entries-empty">
                            Loading your events...
                        </div>
                    ) : events.length === 0 ? (
                        <div className="event-entries-empty">
                            <h3>No Events Found</h3>

                            <p>
                                You have not created any events yet.
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="event-entries-selector">
                                <label htmlFor="eventSelect">
                                    Select Event
                                </label>

                                <select
                                    id="eventSelect"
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

                            {loadingEntries ? (
                                <div className="event-entries-empty">
                                    Loading event entries...
                                </div>
                            ) : eventData && (
                                <>
                                    <section className="event-entries-overview">
                                        <div className="event-entries-overview-header">
                                            <div>
                                                <span>{eventData.code}</span>
                                                <h2>{eventData.title}</h2>
                                                <p>{eventData.format}</p>
                                            </div>

                                            <div className="event-entries-capacity">
                                                <span>Event Capacity</span>
                                                <strong>
                                                    {eventData.capacity}
                                                </strong>
                                            </div>
                                        </div>

                                        <div className="event-entries-stats">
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
                                                <span>Queue Size</span>
                                                <strong>
                                                    {eventData.queueSize}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Total Entries</span>
                                                <strong>
                                                    {summary?.totalEntries || 0}
                                                </strong>
                                            </div>
                                        </div>
                                    </section>

                                    <section className="event-entries-summary">
                                        <h2>Entry Summary</h2>

                                        <div className="event-entries-summary-grid">
                                            {[
                                                ['Confirmed', summary?.confirmed],
                                                ['Waiting', summary?.waiting],
                                                ['Withdrawn', summary?.withdrawn],
                                                ['Expired', summary?.expired],
                                                ['Draft', summary?.draft]
                                            ].map(([label, value]) => (
                                                <div key={label}>
                                                    <span>{label}</span>
                                                    <strong>{value || 0}</strong>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    <section className="event-entries-list">
                                        <div className="event-entries-list-header">
                                            <h2>All Entries</h2>

                                            <span>
                                                {entries.length} records
                                            </span>
                                        </div>

                                        {entries.length === 0 ? (
                                            <div className="event-entries-empty">
                                                No entries have been submitted
                                                for this event.
                                            </div>
                                        ) : (
                                            entries.map(renderEntry)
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

export default EventEntries;
