import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import {
    getAdminEvents,
    getAuditLogs
} from '../../Services/AdminApi/adminService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Payments.css';
import './Audit.css';

const PAGE_LIMIT = 20;

// Actor types offered before the server reports its own list; any
// extra types the response mentions are merged in.
const BASE_ACTOR_TYPES = ['System', 'Admin', 'Organizer', 'Participant', 'Judge'];

function formatFestivalTime(date) {
    if (!date) return 'Not available';
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return 'Not available';
    return parsed.toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

const serverMessageOf = (err, fallback) =>
    err.response?.data?.message ||
    (typeof err.response?.data?.error === 'string'
        ? err.response.data.error
        : '') ||
    fallback;

const normalize = (value) =>
    String(value || '').toLowerCase().replace(/[^a-z]/g, '');

// "refundInstallmentRecorded" / "REFUND_RECORDED" -> readable label.
const prettify = (value) => {
    const text = String(value || '')
        .replace(/[_-]+/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .trim();

    return text
        ? text.charAt(0).toUpperCase() + text.slice(1)
        : '—';
};

const optionValueOf = (option) => {
    if (typeof option === 'string') return option;
    return option?.value || option?.action || option?.name || option?.label || '';
};

const isEmptyValue = (value) =>
    value === null || value === undefined || value === '' ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === 'object' && Object.keys(value).length === 0);

// Readable rendering of before/after/details payloads: nested objects
// become labelled rows instead of raw JSON, primitives print as-is.
function AuditValue({ value, depth = 0 }) {
    if (value === null || value === undefined || value === '') {
        return <span className="audit-value-empty">—</span>;
    }

    if (typeof value === 'boolean') {
        return <span>{value ? 'Yes' : 'No'}</span>;
    }

    if (typeof value !== 'object') {
        return <span>{String(value)}</span>;
    }

    if (depth >= 3) {
        return <span>{JSON.stringify(value)}</span>;
    }

    if (Array.isArray(value)) {
        return (
            <ul className="audit-value-list">
                {value.map((item, index) => (
                    <li key={index}>
                        <AuditValue value={item} depth={depth + 1} />
                    </li>
                ))}
            </ul>
        );
    }

    return (
        <dl className="audit-value-rows">
            {Object.entries(value).map(([key, item]) => (
                <div key={key} className="audit-value-row">
                    <dt>{prettify(key)}</dt>
                    <dd>
                        <AuditValue value={item} depth={depth + 1} />
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function AuditPayload({ title, value }) {
    if (isEmptyValue(value)) return null;

    return (
        <div className="audit-payload">
            <h4>{title}</h4>
            <AuditValue value={value} />
        </div>
    );
}

const actorNameOf = (log) => {
    if (typeof log.actor === 'string' && log.actor.trim()) return log.actor;
    return log.actor?.name || log.actorLabel || log.actorName || '';
};

const isSystemLog = (log) =>
    normalize(log.actorType) === 'system' ||
    normalize(log.actorLabel) === 'system' ||
    (!log.actor && !log.actorLabel && !log.actorName);

const eventLabelOf = (log) => {
    const event = log.event;
    if (!event) return '';
    if (typeof event === 'string') return event;
    const title = event.title || event.eventTitle || '';
    const code = event.code || event.eventCode || '';
    return [title, code ? `(${code})` : ''].filter(Boolean).join(' ');
};

function Audit() {
    const [events, setEvents] = useState([]);
    const [eventId, setEventId] = useState('');
    const [action, setAction] = useState('');
    const [actorType, setActorType] = useState('');
    const [actions, setActions] = useState([]);
    const [actorTypes, setActorTypes] = useState(BASE_ACTOR_TYPES);
    const [page, setPage] = useState(1);
    const [logs, setLogs] = useState([]);
    const [pagination, setPagination] = useState({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [filterError, setFilterError] = useState('');

    const requestRef = useRef(0);

    useEffect(() => {
        const loadEvents = async () => {
            try {
                const data = await getAdminEvents();
                setEvents(data.events || []);
            } catch (err) {
                setFilterError(
                    serverMessageOf(err, 'Failed to load events.')
                );
            }
        };

        loadEvents();
    }, []);

    const fetchLogs = useCallback(async () => {
        const requestId = ++requestRef.current;
        setLoading(true);
        setError('');
        try {
            const data = await getAuditLogs({
                eventId: eventId || undefined,
                action: action || undefined,
                actorType: actorType || undefined,
                page,
                limit: PAGE_LIMIT
            });

            if (requestRef.current !== requestId) return;

            const fetchedLogs = data.auditLogs || data.logs || data.entries || [];
            setLogs(fetchedLogs);
            setPagination(data.pagination || {});

            // Action options come from the response so new audited
            // actions appear without a frontend change; previously
            // seen actions stay listed while a filter is applied.
            const reportedActions = (
                data.actions || data.actionOptions || []
            ).map(optionValueOf).filter(Boolean);
            const observedActions = fetchedLogs
                .map((log) => log.action)
                .filter(Boolean);

            setActions((previous) => [
                ...new Set([...previous, ...reportedActions, ...observedActions])
            ].sort());

            const reportedActorTypes = (
                data.actorTypes || data.actorTypeOptions || []
            ).map(optionValueOf).filter(Boolean);
            const observedActorTypes = fetchedLogs
                .map((log) => log.actorType)
                .filter(Boolean);

            if (reportedActorTypes.length || observedActorTypes.length) {
                setActorTypes((previous) => [
                    ...new Set([
                        ...previous,
                        ...reportedActorTypes,
                        ...observedActorTypes
                    ])
                ]);
            }
        } catch (err) {
            if (requestRef.current === requestId) {
                setError(
                    serverMessageOf(err, 'Failed to retrieve the audit log.')
                );
            }
        } finally {
            if (requestRef.current === requestId) {
                setLoading(false);
            }
        }
    }, [eventId, action, actorType, page]);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs]);

    const handleFilterChange = (setter) => (value) => {
        setter(value);
        setPage(1);
    };

    const totalPages = Number(
        pagination.totalPages ?? pagination.pages ?? 1
    ) || 1;
    const totalLogs = Number(
        pagination.total ?? pagination.totalLogs ?? logs.length
    );
    const hasNextPage = pagination.hasNextPage ?? page < totalPages;
    const hasPreviousPage = pagination.hasPreviousPage ?? page > 1;

    // Keep the selected action selectable even if a filtered response
    // stops reporting it.
    const actionOptions = action && !actions.includes(action)
        ? [action, ...actions]
        : actions;
    const actorTypeOptions = actorType && !actorTypes.includes(actorType)
        ? [actorType, ...actorTypes]
        : actorTypes;

    return (
        <>
            <Navbar />
            <main className="admin-dashboard">
                <section className="admin-welcome">
                    <div className="admin-welcome-content">
                        <div>
                            <h1>Audit Log</h1>
                            <p>
                                Who changed what, and when in festival
                                time — including actions the system took
                                on its own, marked with a System badge.
                            </p>
                        </div>
                    </div>
                    <div className="admin-welcome-actions">
                        <Link to="/admin/reports" className="payments-back-button">
                            Financial Reports
                        </Link>
                    </div>
                </section>

                <section className="payments-content">
                    {error && <div className="admin-error">{error}</div>}
                    {filterError && (
                        <div className="admin-error">{filterError}</div>
                    )}

                    <div className="payments-history-filters">
                        <div className="payments-filter-group">
                            <label htmlFor="audit-event">Event</label>
                            <select
                                id="audit-event"
                                value={eventId}
                                onChange={(event) =>
                                    handleFilterChange(setEventId)(event.target.value)
                                }
                            >
                                <option value="">All events</option>
                                {events.map((event) => (
                                    <option
                                        key={event._id || event.id}
                                        value={event._id || event.id}
                                    >
                                        {event.title}
                                        {event.code ? ` (${event.code})` : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="payments-filter-group">
                            <label htmlFor="audit-action">Action</label>
                            <select
                                id="audit-action"
                                value={action}
                                onChange={(event) =>
                                    handleFilterChange(setAction)(event.target.value)
                                }
                            >
                                <option value="">All actions</option>
                                {actionOptions.map((option) => (
                                    <option key={option} value={option}>
                                        {prettify(option)}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="payments-filter-group">
                            <label htmlFor="audit-actor-type">Actor Type</label>
                            <select
                                id="audit-actor-type"
                                value={actorType}
                                onChange={(event) =>
                                    handleFilterChange(setActorType)(event.target.value)
                                }
                            >
                                <option value="">All actors</option>
                                {actorTypeOptions.map((option) => (
                                    <option key={option} value={option}>
                                        {prettify(option)}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <p className="audit-count">
                        {loading && logs.length === 0
                            ? 'Loading audit log…'
                            : `${Number.isFinite(totalLogs) ? totalLogs : logs.length} audit entr${
                                (Number.isFinite(totalLogs) ? totalLogs : logs.length) === 1
                                    ? 'y'
                                    : 'ies'
                            }`}
                    </p>

                    {!loading && logs.length === 0 ? (
                        <p>No audit entries match these filters.</p>
                    ) : (
                        logs.map((log, index) => {
                            const system = isSystemLog(log);
                            const actorName = actorNameOf(log);
                            const eventLabel = eventLabelOf(log);
                            const occurredAt =
                                log.occurredAt || log.festivalTime ||
                                log.createdAt || log.timestamp;

                            return (
                                <section
                                    key={log.id || log._id || index}
                                    className="audit-card"
                                >
                                    <div className="audit-card-header">
                                        <div>
                                            <h2>{prettify(log.action)}</h2>
                                            <p>
                                                {system ? (
                                                    <span className="audit-system-badge">
                                                        System
                                                    </span>
                                                ) : (
                                                    <strong>
                                                        {actorName || 'Unknown actor'}
                                                    </strong>
                                                )}
                                                {log.actorType &&
                                                    !system &&
                                                    ` · ${prettify(log.actorType)}`}
                                                {log.actor?.email &&
                                                    ` (${log.actor.email})`}
                                            </p>
                                            <p>
                                                Festival time:{' '}
                                                {formatFestivalTime(occurredAt)}
                                            </p>
                                            {(log.entityType || log.entityId) && (
                                                <p>
                                                    Entity:{' '}
                                                    {prettify(log.entityType)}
                                                    {log.entityId &&
                                                        ` · ${log.entityId}`}
                                                </p>
                                            )}
                                            {eventLabel && (
                                                <p>Event: {eventLabel}</p>
                                            )}
                                        </div>
                                        {system && (
                                            <span className="audit-system-badge">
                                                System
                                            </span>
                                        )}
                                    </div>

                                    <div className="audit-payloads">
                                        <AuditPayload
                                            title="Before"
                                            value={log.before}
                                        />
                                        <AuditPayload
                                            title="After"
                                            value={log.after}
                                        />
                                        <AuditPayload
                                            title="Details"
                                            value={log.details ?? log.metadata}
                                        />
                                    </div>
                                </section>
                            );
                        })
                    )}

                    <div className="audit-pagination">
                        <button
                            type="button"
                            disabled={loading || !hasPreviousPage}
                            onClick={() => setPage(page - 1)}
                        >
                            Previous
                        </button>
                        <span>
                            Page {page} of {totalPages}
                            {Number.isFinite(totalLogs)
                                ? ` · ${totalLogs} entries`
                                : ''}
                        </span>
                        <button
                            type="button"
                            disabled={loading || !hasNextPage}
                            onClick={() => setPage(page + 1)}
                        >
                            Next
                        </button>
                    </div>
                </section>
            </main>
            <Footer />
        </>
    );
}

export default Audit;
