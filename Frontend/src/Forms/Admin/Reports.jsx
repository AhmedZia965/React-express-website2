import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import {
    filterUsers,
    getAdminEvents,
    getFinancialHistory,
    getFinancialReport,
    getUsers
} from '../../Services/AdminApi/adminService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Payments.css';
import './Reports.css';

const PAGE_LIMIT = 20;

function formatDate(date) {
    if (!date) return 'Not available';
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return 'Not available';
    return parsed.toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

const money = (amount) =>
    `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;

const serverMessageOf = (err, fallback) =>
    err.response?.data?.message ||
    (typeof err.response?.data?.error === 'string'
        ? err.response.data.error
        : '') ||
    fallback;

// First defined, non-empty value among the given field names, so the
// page keeps working if the report renames a total.
const pick = (source, keys) => {
    if (!source || typeof source !== 'object') return undefined;

    for (const key of keys) {
        const value = source[key];
        if (value !== undefined && value !== null && value !== '') {
            return value;
        }
    }

    return undefined;
};

const amountOf = (source, keys) => {
    const value = Number(pick(source, keys));
    return Number.isFinite(value) ? value : 0;
};

const nameOf = (person) => {
    if (!person) return '';
    if (typeof person === 'string') return person;
    return person.name || person.fullName || '';
};

// Entry counts by status arrive either as { Confirmed: 3, ... } or as
// [{ status: 'Confirmed', count: 3 }, ...]; normalise to pairs.
const statusCountsOf = (source) => {
    const counts = pick(source, [
        'entryCountsByStatus',
        'entriesByStatus',
        'entryStatusCounts',
        'statusCounts'
    ]);

    if (Array.isArray(counts)) {
        return counts
            .map((item) => ({
                status: item?.status || item?.name || item?.label || '—',
                count: Number(item?.count ?? item?.total ?? item?.value ?? 0)
            }))
            .filter((item) => Number.isFinite(item.count));
    }

    if (counts && typeof counts === 'object') {
        return Object.entries(counts).map(([status, count]) => ({
            status,
            count: Number(count) || 0
        }));
    }

    return [];
};

const statusCountsText = (source) => {
    const counts = statusCountsOf(source);
    return counts.length
        ? counts.map(({ status, count }) => `${status}: ${count}`).join(' · ')
        : '—';
};

const totalsOf = (source) => ({
    totalEntries: amountOf(source, ['totalEntries', 'entriesTotal', 'total']),
    verifiedReceipts: amountOf(source, [
        'verifiedReceipts',
        'totalVerifiedReceipts',
        'verifiedAmount',
        'receiptsVerified'
    ]),
    refundsPaid: amountOf(source, [
        'refundsPaid',
        'refundPaid',
        'totalRefundsPaid'
    ]),
    refundsOutstanding: amountOf(source, [
        'refundsOutstanding',
        'refundOutstanding',
        'refundsDue',
        'refundDue',
        'refundStillDue',
        'outstandingRefunds'
    ]),
    refundEntitlement: amountOf(source, [
        'refundEntitlement',
        'totalRefundEntitlement'
    ]),
    netCashRetained: amountOf(source, [
        'netCashRetained',
        'netRetained',
        'netCash'
    ])
});

const idOf = (item) => item?._id || item?.id || '';

const organizerIdOfEvent = (event) =>
    event?.organizerId ||
    (typeof event?.organizer === 'object'
        ? idOf(event.organizer)
        : event?.organizer) ||
    '';

// Same Zod + react-hook-form pattern as Appeals/Refunds. A statement
// lookup takes exactly one identifier: an entry ID or a payment
// reference, never both and never neither.
const lookupSchema = z.object({
    entryId: z.string()
        .trim()
        .max(100, 'Entry ID cannot exceed 100 characters.'),
    reference: z.string()
        .trim()
        .max(100, 'Payment reference cannot exceed 100 characters.')
}).superRefine((data, context) => {
    const hasEntryId = Boolean(data.entryId);
    const hasReference = Boolean(data.reference);

    if (hasEntryId === hasReference) {
        context.addIssue({
            code: 'custom',
            path: ['entryId'],
            message:
                'Enter exactly one of entry ID or payment reference.'
        });
    }
});

function LookupForm({ submitting, onLookup }) {
    const {
        register,
        handleSubmit,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(lookupSchema),
        defaultValues: { entryId: '', reference: '' }
    });

    return (
        <form className="reports-lookup-form" onSubmit={handleSubmit(onLookup)}>
            <label>
                Entry ID
                <input
                    type="text"
                    maxLength="100"
                    placeholder="Entry ID"
                    {...register('entryId')}
                />
                {errors.entryId && (
                    <span className="form-error">{errors.entryId.message}</span>
                )}
            </label>
            <span className="reports-lookup-or">or</span>
            <label>
                Payment reference
                <input
                    type="text"
                    maxLength="100"
                    placeholder="Payment reference"
                    {...register('reference')}
                />
                {errors.reference && (
                    <span className="form-error">
                        {errors.reference.message}
                    </span>
                )}
            </label>
            <button type="submit" disabled={submitting}>
                {submitting ? 'Looking up…' : 'View Statement History'}
            </button>
        </form>
    );
}

function BreakdownTable({ title, rows, rowLabel }) {
    if (!rows.length) return null;

    return (
        <>
            {title && <h3 className="reports-subtitle">{title}</h3>}
            <div className="reports-table-wrapper">
                <table className="reports-table">
                    <thead>
                        <tr>
                            <th>{rowLabel}</th>
                            <th>Entries</th>
                            <th>Entries by Status</th>
                            <th>Verified Receipts</th>
                            <th>Refunds Paid</th>
                            <th>Refunds Outstanding</th>
                            <th>Net Cash Retained</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, index) => {
                            const totals = totalsOf(row);
                            const heading =
                                row.eventTitle || row.organizerName ||
                                row.title || row.name || '—';
                            const subheading = [
                                row.eventCode,
                                row.eventTitle && row.organizerName
                                    ? row.organizerName
                                    : ''
                            ].filter(Boolean).join(' · ');

                            return (
                                <tr
                                    key={
                                        row.eventId || row.organizerId ||
                                        `${heading}-${index}`
                                    }
                                >
                                    <td>
                                        <strong>{heading}</strong>
                                        {subheading && (
                                            <span className="reports-cell-note">
                                                {subheading}
                                            </span>
                                        )}
                                    </td>
                                    <td>{totals.totalEntries}</td>
                                    <td>{statusCountsText(row)}</td>
                                    <td>{money(totals.verifiedReceipts)}</td>
                                    <td>{money(totals.refundsPaid)}</td>
                                    <td>{money(totals.refundsOutstanding)}</td>
                                    <td>{money(totals.netCashRetained)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </>
    );
}

function StatementHistory({ history }) {
    const entry = history.entry || {};
    const event = history.event || entry.event || {};
    const organizer = history.organizer || event.organizer || {};
    const statement = history.statement || null;
    const lookup = history.lookup || {};

    const payerName =
        nameOf(history.payer) ||
        history.payerName ||
        nameOf(entry.payer) ||
        nameOf(entry.paymentAuthorizedUser) ||
        nameOf(statement?.payer) ||
        '';

    const rosterSource =
        history.roster || history.rosterNames || entry.roster ||
        entry.rosterNames || entry.participants || statement?.roster || [];
    const rosterNames = (Array.isArray(rosterSource) ? rosterSource : [])
        .map((member) => nameOf(member))
        .filter(Boolean);

    const payments = Array.isArray(statement?.payments)
        ? statement.payments
        : Array.isArray(history.payments) ? history.payments : [];
    const installments = Array.isArray(statement?.refundInstallments)
        ? statement.refundInstallments
        : Array.isArray(statement?.refunds)
            ? statement.refunds
            : Array.isArray(history.refunds) ? history.refunds : [];

    const statementFields = statement ? [
        ['Original Fee', money(amountOf(statement, ['originalFee', 'fee']))],
        ['Discount', money(amountOf(statement, ['discountAmount', 'discount']))],
        ['Charge', money(amountOf(statement, ['charge', 'amountDue', 'totalCharge']))],
        ['Verified Amount', money(amountOf(statement, ['verifiedAmount', 'verifiedReceipts']))],
        ['Balance Due', money(amountOf(statement, ['balanceDue', 'outstandingBalance']))],
        ['Refund Entitlement', money(amountOf(statement, ['refundEntitlement']))],
        ['Refund Paid', money(amountOf(statement, ['refundPaid', 'refundsPaid']))],
        ['Refund Still Due', money(amountOf(statement, [
            'refundDue', 'refundStillDue', 'refundsOutstanding'
        ]))]
    ] : [];

    return (
        <div className="reports-history">
            <div className="reports-card-header">
                <div>
                    <h3>
                        {event.title || entry.eventTitle || 'Entry Statement'}
                        {(event.code || entry.eventCode) &&
                            ` (${event.code || entry.eventCode})`}
                    </h3>
                    <p>
                        Entry {String(entry.id || entry._id || entry.entryId || '—')}
                        {(entry.status || entry.entryStatus) &&
                            ` · Status ${entry.status || entry.entryStatus}`}
                        {(entry.type || entry.entryType) &&
                            ` · ${entry.type || entry.entryType}`}
                        {entry.teamName && ` · ${entry.teamName}`}
                    </p>
                    {(nameOf(organizer) || history.organizerName) && (
                        <p>
                            Organizer: {nameOf(organizer) || history.organizerName}
                            {organizer.email ? ` (${organizer.email})` : ''}
                        </p>
                    )}
                    {payerName && <p>Payer: {payerName}</p>}
                    {rosterNames.length > 0 && (
                        <p>Roster: {rosterNames.join(', ')}</p>
                    )}
                    {lookup.value && (
                        <p>
                            Looked up by {lookup.type || 'identifier'}:{' '}
                            {lookup.value}
                        </p>
                    )}
                </div>
            </div>

            {statement ? (
                <>
                    <div className="reports-details">
                        {statementFields.map(([label, value]) => (
                            <div key={label}>
                                <span>{label}</span>
                                <strong>{value}</strong>
                            </div>
                        ))}
                    </div>

                    <h4 className="reports-subtitle">Payments</h4>
                    {payments.length === 0 ? (
                        <p className="reports-note">No payments recorded.</p>
                    ) : (
                        <div className="reports-table-wrapper">
                            <table className="reports-table">
                                <thead>
                                    <tr>
                                        <th>Reference</th>
                                        <th>Amount</th>
                                        <th>Status</th>
                                        <th>Date</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {payments.map((payment, index) => (
                                        <tr key={payment._id || payment.id || index}>
                                            <td>{payment.reference || '—'}</td>
                                            <td>{money(payment.amount)}</td>
                                            <td>{payment.status || '—'}</td>
                                            <td>
                                                {formatDate(
                                                    payment.verifiedAt ||
                                                    payment.submittedAt ||
                                                    payment.createdAt
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <h4 className="reports-subtitle">Refund Installments</h4>
                    {installments.length === 0 ? (
                        <p className="reports-note">
                            No refund installments recorded.
                        </p>
                    ) : (
                        <div className="reports-table-wrapper">
                            <table className="reports-table">
                                <thead>
                                    <tr>
                                        <th>Transaction ID</th>
                                        <th>Amount</th>
                                        <th>Reason</th>
                                        <th>Recorded</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {installments.map((refund, index) => (
                                        <tr key={refund._id || refund.id || index}>
                                            <td>{refund.transactionId || '—'}</td>
                                            <td>{money(refund.amount)}</td>
                                            <td>{refund.reason || '—'}</td>
                                            <td>
                                                {formatDate(
                                                    refund.recordedAt ||
                                                    refund.createdAt
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            ) : (
                <p className="reports-note">
                    No statement exists for this entry yet, so there is no
                    payment or refund history to show.
                </p>
            )}
        </div>
    );
}

function Reports() {
    const [organizers, setOrganizers] = useState([]);
    const [events, setEvents] = useState([]);
    const [organizerId, setOrganizerId] = useState('');
    const [eventId, setEventId] = useState('');
    const [page, setPage] = useState(1);
    const [report, setReport] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [filterError, setFilterError] = useState('');
    const [history, setHistory] = useState(null);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [historyError, setHistoryError] = useState('');

    const requestRef = useRef(0);

    // Filter options: organizers from the existing user endpoints and
    // events from the admin events endpoint. A failure here only
    // narrows the dropdowns; the report itself still loads unfiltered.
    useEffect(() => {
        const loadOptions = async () => {
            try {
                let organizerList = [];

                try {
                    const data = await filterUsers('Organizer');
                    organizerList = data.users || data.organizers || [];
                } catch {
                    organizerList = [];
                }

                if (!organizerList.length) {
                    const data = await getUsers();
                    organizerList = (data.users || [])
                        .filter((user) => user.role === 'Organizer');
                }

                setOrganizers(organizerList);
            } catch (err) {
                setFilterError(
                    serverMessageOf(err, 'Failed to load organizers.')
                );
            }

            try {
                const data = await getAdminEvents();
                setEvents(data.events || []);
            } catch (err) {
                setFilterError(
                    serverMessageOf(err, 'Failed to load events.')
                );
            }
        };

        loadOptions();
    }, []);

    const fetchReport = useCallback(async () => {
        const requestId = ++requestRef.current;
        setLoading(true);
        setError('');
        try {
            const data = await getFinancialReport({
                organizerId: organizerId || undefined,
                eventId: eventId || undefined,
                page,
                limit: PAGE_LIMIT
            });

            if (requestRef.current === requestId) {
                setReport(data);
            }
        } catch (err) {
            if (requestRef.current === requestId) {
                setError(
                    serverMessageOf(err, 'Failed to retrieve the financial report.')
                );
            }
        } finally {
            if (requestRef.current === requestId) {
                setLoading(false);
            }
        }
    }, [organizerId, eventId, page]);

    useEffect(() => {
        fetchReport();
    }, [fetchReport]);

    // Organizer and event filters apply jointly; choosing an organizer
    // narrows the event list to that organizer's events (events whose
    // organizer is unknown stay selectable).
    const visibleEvents = organizerId
        ? events.filter((event) => {
            const owner = organizerIdOfEvent(event);
            return !owner || String(owner) === String(organizerId);
        })
        : events;

    const handleOrganizerChange = (value) => {
        setOrganizerId(value);
        setPage(1);

        if (value && eventId) {
            const selected = events.find(
                (event) => String(idOf(event)) === String(eventId)
            );
            const owner = selected ? organizerIdOfEvent(selected) : '';
            if (owner && String(owner) !== String(value)) {
                setEventId('');
            }
        }
    };

    const handleEventChange = (value) => {
        setEventId(value);
        setPage(1);
    };

    const handleLookup = async (data) => {
        const entryIdValue = data.entryId.trim();
        const referenceValue = data.reference.trim();

        setHistoryLoading(true);
        setHistoryError('');
        setHistory(null);
        try {
            const result = await getFinancialHistory(
                entryIdValue
                    ? { entryId: entryIdValue }
                    : { reference: referenceValue }
            );
            setHistory(result);
        } catch (err) {
            setHistoryError(
                serverMessageOf(err, 'No statement history found for that lookup.')
            );
        } finally {
            setHistoryLoading(false);
        }
    };

    const summary = report?.summary || report?.totals || {};
    const summaryTotals = totalsOf(summary);
    const summaryStatusCounts = statusCountsOf(summary);
    const byEvent = report?.byEvent || report?.breakdownByEvent ||
        report?.breakdown?.byEvent || report?.events || [];
    const byOrganizer = report?.byOrganizer || report?.breakdownByOrganizer ||
        report?.breakdown?.byOrganizer || report?.organizers || [];
    const entries = report?.entries || [];
    const pagination = report?.pagination || {};
    const totalPages = Number(
        pagination.totalPages ?? pagination.pages ?? 1
    ) || 1;
    const totalEntries = Number(
        pagination.total ?? pagination.totalEntries ?? entries.length
    );

    const summaryCards = [
        ['Total Entries', String(summaryTotals.totalEntries)],
        ['Verified Receipts', money(summaryTotals.verifiedReceipts)],
        ['Refunds Paid', money(summaryTotals.refundsPaid)],
        ['Refunds Outstanding', money(summaryTotals.refundsOutstanding)],
        ['Refund Entitlement', money(summaryTotals.refundEntitlement)],
        ['Net Cash Retained', money(summaryTotals.netCashRetained)]
    ];

    return (
        <>
            <Navbar />
            <main className="admin-dashboard">
                <section className="admin-welcome">
                    <div className="admin-welcome-content">
                        <div>
                            <h1>Financial Reports</h1>
                            <p>
                                Entries, verified receipts and refunds
                                across the festival, filterable by organizer
                                and event together. Look up any single
                                entry&apos;s statement history by entry ID
                                or payment reference.
                            </p>
                        </div>
                    </div>
                    <div className="admin-welcome-actions">
                        <Link to="/admin/audit" className="payments-back-button">
                            Audit Log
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
                            <label htmlFor="reports-organizer">Organizer</label>
                            <select
                                id="reports-organizer"
                                value={organizerId}
                                onChange={(event) =>
                                    handleOrganizerChange(event.target.value)
                                }
                            >
                                <option value="">All organizers</option>
                                {organizers.map((organizer) => (
                                    <option
                                        key={idOf(organizer)}
                                        value={idOf(organizer)}
                                    >
                                        {organizer.name}
                                        {organizer.email
                                            ? ` (${organizer.email})`
                                            : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="payments-filter-group">
                            <label htmlFor="reports-event">Event</label>
                            <select
                                id="reports-event"
                                value={eventId}
                                onChange={(event) =>
                                    handleEventChange(event.target.value)
                                }
                            >
                                <option value="">All events</option>
                                {visibleEvents.map((event) => (
                                    <option key={idOf(event)} value={idOf(event)}>
                                        {event.title}
                                        {event.code ? ` (${event.code})` : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {loading && !report ? (
                        <p>Loading financial report…</p>
                    ) : report ? (
                        <>
                            {loading && (
                                <p className="reports-note">
                                    Refreshing report…
                                </p>
                            )}

                            <div className="reports-summary-grid">
                                {summaryCards.map(([label, value]) => (
                                    <div key={label} className="reports-summary-card">
                                        <span>{label}</span>
                                        <strong>{value}</strong>
                                    </div>
                                ))}
                            </div>

                            {summaryStatusCounts.length > 0 && (
                                <div className="reports-status-counts">
                                    <span>Entries by status:</span>
                                    {summaryStatusCounts.map(({ status, count }) => (
                                        <span
                                            key={status}
                                            className="reports-status-chip"
                                        >
                                            {status}: <strong>{count}</strong>
                                        </span>
                                    ))}
                                </div>
                            )}

                            <section className="reports-card">
                                <h2>Breakdown by Event</h2>
                                {byEvent.length === 0 ? (
                                    <p className="reports-note">
                                        No events match these filters.
                                    </p>
                                ) : (
                                    <BreakdownTable
                                        title=""
                                        rows={byEvent}
                                        rowLabel="Event"
                                    />
                                )}
                                <BreakdownTable
                                    title="Breakdown by Organizer"
                                    rows={byOrganizer}
                                    rowLabel="Organizer"
                                />
                            </section>

                            <section className="reports-card">
                                <h2>Entries</h2>
                                {entries.length === 0 ? (
                                    <p className="reports-note">
                                        No entries match these filters.
                                    </p>
                                ) : (
                                    <div className="reports-table-wrapper">
                                        <table className="reports-table">
                                            <thead>
                                                <tr>
                                                    <th>Entry</th>
                                                    <th>Event</th>
                                                    <th>Organizer</th>
                                                    <th>Status</th>
                                                    <th>Verified</th>
                                                    <th>Refunds Paid</th>
                                                    <th>Outstanding</th>
                                                    <th>Net Retained</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {entries.map((entry, index) => {
                                                    const totals = totalsOf(entry);
                                                    const entryIdValue =
                                                        entry.entryId || entry.id ||
                                                        entry._id || '—';
                                                    const payer =
                                                        nameOf(entry.payer) ||
                                                        entry.payerName ||
                                                        entry.teamName || '';

                                                    return (
                                                        <tr key={`${entryIdValue}-${index}`}>
                                                            <td>
                                                                <strong>
                                                                    {String(entryIdValue)}
                                                                </strong>
                                                                {payer && (
                                                                    <span className="reports-cell-note">
                                                                        {payer}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td>
                                                                {entry.eventTitle ||
                                                                    entry.event?.title || '—'}
                                                                {(entry.eventCode ||
                                                                    entry.event?.code) && (
                                                                    <span className="reports-cell-note">
                                                                        {entry.eventCode ||
                                                                            entry.event?.code}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td>
                                                                {entry.organizerName ||
                                                                    nameOf(entry.organizer) ||
                                                                    '—'}
                                                            </td>
                                                            <td>
                                                                {entry.status ||
                                                                    entry.entryStatus ||
                                                                    '—'}
                                                            </td>
                                                            <td>{money(totals.verifiedReceipts)}</td>
                                                            <td>{money(totals.refundsPaid)}</td>
                                                            <td>{money(totals.refundsOutstanding)}</td>
                                                            <td>{money(totals.netCashRetained)}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                <div className="reports-pagination">
                                    <button
                                        type="button"
                                        disabled={loading || page <= 1}
                                        onClick={() => setPage(page - 1)}
                                    >
                                        Previous
                                    </button>
                                    <span>
                                        Page {page} of {totalPages}
                                        {Number.isFinite(totalEntries)
                                            ? ` · ${totalEntries} entries`
                                            : ''}
                                    </span>
                                    <button
                                        type="button"
                                        disabled={loading || page >= totalPages}
                                        onClick={() => setPage(page + 1)}
                                    >
                                        Next
                                    </button>
                                </div>
                            </section>
                        </>
                    ) : null}

                    <section className="reports-card">
                        <h2>Statement History Lookup</h2>
                        <p className="reports-note">
                            Enter exactly one identifier — an entry ID or a
                            payment reference — to see that entry&apos;s
                            charge, payments and refund installments.
                        </p>
                        <LookupForm
                            submitting={historyLoading}
                            onLookup={handleLookup}
                        />
                        {historyError && (
                            <div className="admin-error" role="alert">
                                {historyError}
                            </div>
                        )}
                        {historyLoading && <p>Loading statement history…</p>}
                        {history && <StatementHistory history={history} />}
                    </section>
                </section>
            </main>
            <Footer />
        </>
    );
}

export default Reports;
