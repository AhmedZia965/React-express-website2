import mongoose from "mongoose";

import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import User from "../../models/User.js";
import {
    ENTRY_STATUSES,
    INVOICE_STATUSES,
    PAYMENT_STATUSES,
    createReportError,
    paginationMeta,
    parsePagination,
    sendReportError,
    zeroFilledCounts
} from "../../utils/adminReports.js";

// GET /api/admin/reports/financial?organizerId=&eventId=&page=&limit=
//
// Scope is every event matching the organizer and/or event filter (either
// or neither; cancelled and withdrawn records stay in scope). A supplied
// id that is malformed is a 400; a well-formed organizer/event id that
// does not exist is a 404, so a typo never looks like an empty festival.
// When both filters are supplied and individually exist but the event
// belongs to another organizer, the joint scope is simply empty: the
// filters are echoed and every total is zero.
//
// Money is recomputed from the source records, never from cached invoice
// totals: verifiedReceipts sums Verified payments only, refundsPaid sums
// refund installments, and refundsOutstanding is, per invoice,
// max(0, refundEntitlement - installments paid). Summary and breakdown
// totals always cover the whole scope; page/limit paginate only the
// entries detail list.
const getFinancialReport = async (req, res) => {
    try {
        const organizerId = req.query.organizerId
            ? String(req.query.organizerId).trim()
            : null;
        const eventId = req.query.eventId
            ? String(req.query.eventId).trim()
            : null;

        if (organizerId && !mongoose.Types.ObjectId.isValid(organizerId)) {
            throw createReportError(
                "Invalid organizer ID.",
                400,
                "INVALID_ORGANIZER_ID"
            );
        }
        if (eventId && !mongoose.Types.ObjectId.isValid(eventId)) {
            throw createReportError(
                "Invalid event ID.",
                400,
                "INVALID_EVENT_ID"
            );
        }

        const { page, limit } = parsePagination(req.query, {
            defaultLimit: 20,
            maxLimit: 100
        });

        const [organizer, filteredEvent] = await Promise.all([
            organizerId
                ? User.findOne({ _id: organizerId, role: "Organizer" })
                    .select("name role")
                    .lean()
                : null,
            eventId
                ? Event.findById(eventId)
                    .select("code title organizer isPublished isCancelled")
                    .lean()
                : null
        ]);

        if (organizerId && !organizer) {
            throw createReportError(
                "Organizer not found.",
                404,
                "ORGANIZER_NOT_FOUND"
            );
        }
        if (eventId && !filteredEvent) {
            throw createReportError(
                "Event not found.",
                404,
                "EVENT_NOT_FOUND"
            );
        }

        const eventFilter = {};
        if (organizerId) eventFilter.organizer = organizerId;
        if (eventId) eventFilter._id = eventId;

        const events = await Event.find(eventFilter)
            .select(
                "code title format organizer isPublished isCancelled cancelledAt"
            )
            .sort({ code: 1 })
            .lean();
        const eventIds = events.map((event) => event._id);

        const [entries, invoices, payments, refunds, organizers] =
            await Promise.all([
                EventRegistration.find({ event: { $in: eventIds } })
                    .select(
                        "event entryType teamName originalTeamName status " +
                        "participant captain submissionDivision " +
                        "submissionSequence submittedAt confirmedAt " +
                        "withdrawnAt withdrawalType expiredAt"
                    )
                    .sort({ submittedAt: -1, _id: -1 })
                    .lean(),
                Invoice.find({ event: { $in: eventIds } }).lean(),
                Payment.find({ event: { $in: eventIds } })
                    .select("event invoice entry amount status")
                    .lean(),
                Refund.find({ event: { $in: eventIds } })
                    .select("event invoice entry amount")
                    .lean(),
                User.find({
                    _id: {
                        $in: [
                            ...new Set(
                                events.map((event) =>
                                    String(event.organizer)
                                )
                            )
                        ]
                    }
                })
                    .select("name role")
                    .lean()
            ]);

        const organizerById = new Map(
            organizers.map((user) => [String(user._id), user])
        );
        const person = (user) => user
            ? { id: String(user._id), name: user.name, role: user.role }
            : null;

        // Refund installments grouped per invoice: the recomputed paid /
        // outstanding figures below all derive from these records.
        const installmentsByInvoice = new Map();
        for (const refund of refunds) {
            const key = String(refund.invoice);
            installmentsByInvoice.set(
                key,
                (installmentsByInvoice.get(key) || 0) + Number(refund.amount || 0)
            );
        }
        const invoiceByEntry = new Map(
            invoices.map((invoice) => [String(invoice.entry), invoice])
        );
        const eventById = new Map(
            events.map((event) => [String(event._id), event])
        );

        const emptyBucket = () => ({
            entryCountsByStatus: zeroFilledCounts(ENTRY_STATUSES),
            totalEntries: 0,
            invoiceCountsByStatus: zeroFilledCounts(INVOICE_STATUSES),
            totalInvoices: 0,
            paymentCountsByStatus: zeroFilledCounts(PAYMENT_STATUSES),
            totalPayments: 0,
            refundCount: 0,
            totalInvoiced: 0,
            totalBalanceDue: 0,
            verifiedReceipts: 0,
            refundEntitlement: 0,
            refundsPaid: 0,
            refundsOutstanding: 0,
            overRefundedAmount: 0
        });

        const addEntry = (bucket, entry) => {
            if (bucket.entryCountsByStatus[entry.status] !== undefined) {
                bucket.entryCountsByStatus[entry.status] += 1;
            }
            bucket.totalEntries += 1;
        };
        const addInvoice = (bucket, invoice) => {
            if (bucket.invoiceCountsByStatus[invoice.status] !== undefined) {
                bucket.invoiceCountsByStatus[invoice.status] += 1;
            }
            bucket.totalInvoices += 1;
            bucket.totalInvoiced += Number(invoice.amountDue || 0);
            bucket.totalBalanceDue += Number(invoice.balanceDue || 0);
            const entitlement = Number(invoice.refundEntitlement || 0);
            const paid = installmentsByInvoice.get(String(invoice._id)) || 0;
            bucket.refundEntitlement += entitlement;
            bucket.refundsOutstanding += Math.max(0, entitlement - paid);
            bucket.overRefundedAmount += Math.max(0, paid - entitlement);
        };
        const addPayment = (bucket, payment) => {
            if (bucket.paymentCountsByStatus[payment.status] !== undefined) {
                bucket.paymentCountsByStatus[payment.status] += 1;
            }
            bucket.totalPayments += 1;
            if (payment.status === "Verified") {
                bucket.verifiedReceipts += Number(payment.amount || 0);
            }
        };
        const addRefund = (bucket, refund) => {
            bucket.refundCount += 1;
            bucket.refundsPaid += Number(refund.amount || 0);
        };
        const finalize = (bucket) => ({
            ...bucket,
            entriesByStatus: bucket.entryCountsByStatus,
            invoicesByStatus: bucket.invoiceCountsByStatus,
            totalVerifiedReceipts: bucket.verifiedReceipts,
            totalRefundEntitlement: bucket.refundEntitlement,
            totalRefundsPaid: bucket.refundsPaid,
            refundDue: bucket.refundsOutstanding,
            refundStillDue: bucket.refundsOutstanding,
            netCashRetained: bucket.verifiedReceipts - bucket.refundsPaid,
            netRetained: bucket.verifiedReceipts - bucket.refundsPaid
        });

        const summaryBucket = emptyBucket();
        const bucketByEvent = new Map(
            events.map((event) => [String(event._id), emptyBucket()])
        );
        const bucketByOrganizer = new Map();
        const organizerBucket = (organizerKey) => {
            if (!bucketByOrganizer.has(organizerKey)) {
                bucketByOrganizer.set(organizerKey, {
                    ...emptyBucket(),
                    eventCount: 0
                });
            }
            return bucketByOrganizer.get(organizerKey);
        };
        for (const event of events) {
            organizerBucket(String(event.organizer)).eventCount += 1;
        }
        // A filtered organizer with no events still gets a zero row.
        if (organizerId) organizerBucket(organizerId);

        const apply = (record, add) => {
            add(summaryBucket, record);
            const eventBucket = bucketByEvent.get(String(record.event));
            if (eventBucket) add(eventBucket, record);
            const event = eventById.get(String(record.event));
            if (event) add(organizerBucket(String(event.organizer)), record);
        };
        entries.forEach((entry) => apply(entry, addEntry));
        invoices.forEach((invoice) => apply(invoice, addInvoice));
        payments.forEach((payment) => apply(payment, addPayment));
        refunds.forEach((refund) => apply(refund, addRefund));

        const byEvent = events.map((event) => {
            const eventOrganizer = organizerById.get(String(event.organizer));
            return {
                eventId: String(event._id),
                id: String(event._id),
                eventCode: event.code,
                code: event.code,
                eventTitle: event.title,
                title: event.title,
                format: event.format,
                isPublished: Boolean(event.isPublished),
                isCancelled: Boolean(event.isCancelled),
                organizerId: String(event.organizer),
                organizerName: eventOrganizer?.name || null,
                organizer: person(eventOrganizer) || {
                    id: String(event.organizer),
                    name: null,
                    role: "Organizer"
                },
                ...finalize(bucketByEvent.get(String(event._id)))
            };
        });

        const byOrganizer = [...bucketByOrganizer.entries()]
            .map(([key, bucket]) => {
                const user = organizerById.get(key) ||
                    (organizer && String(organizer._id) === key
                        ? organizer
                        : null);
                const { eventCount, ...rest } = bucket;
                return {
                    organizerId: key,
                    id: key,
                    organizerName: user?.name || null,
                    name: user?.name || null,
                    organizer: person(user) || {
                        id: key,
                        name: null,
                        role: "Organizer"
                    },
                    eventCount,
                    totalEvents: eventCount,
                    ...finalize(rest)
                };
            })
            .sort((a, b) =>
                String(a.organizerName || "").localeCompare(
                    String(b.organizerName || "")
                )
            );

        // Entry detail page. Names only (no emails), matching the other
        // admin report surfaces.
        const total = entries.length;
        const pageEntries = entries.slice((page - 1) * limit, page * limit);
        const peopleIds = [
            ...new Set(
                pageEntries.flatMap((entry) =>
                    [entry.participant, entry.captain]
                        .filter(Boolean)
                        .map(String)
                )
            )
        ];
        const people = peopleIds.length
            ? await User.find({ _id: { $in: peopleIds } })
                .select("name role")
                .lean()
            : [];
        const personById = new Map(
            people.map((user) => [String(user._id), person(user)])
        );

        const entryRows = pageEntries.map((entry) => {
            const event = eventById.get(String(entry.event));
            const invoice = invoiceByEntry.get(String(entry._id)) || null;
            const installmentsPaid = invoice
                ? installmentsByInvoice.get(String(invoice._id)) || 0
                : 0;
            const entitlement = invoice
                ? Number(invoice.refundEntitlement || 0)
                : 0;
            const outstanding = Math.max(0, entitlement - installmentsPaid);
            return {
                entryId: String(entry._id),
                id: String(entry._id),
                eventId: String(entry.event),
                event: event
                    ? {
                        id: String(event._id),
                        code: event.code,
                        title: event.title
                    }
                    : null,
                eventCode: event?.code || null,
                eventTitle: event?.title || null,
                organizerId: event ? String(event.organizer) : null,
                status: entry.status,
                entryStatus: entry.status,
                entryType: entry.entryType,
                teamName: entry.teamName ?? null,
                originalTeamName: entry.originalTeamName ?? null,
                participant: entry.participant
                    ? personById.get(String(entry.participant)) || {
                        id: String(entry.participant),
                        name: null,
                        role: "Participant"
                    }
                    : null,
                captain: entry.captain
                    ? personById.get(String(entry.captain)) || {
                        id: String(entry.captain),
                        name: null,
                        role: "Participant"
                    }
                    : null,
                submissionDivision: entry.submissionDivision ?? null,
                division: entry.submissionDivision ?? null,
                submissionSequence: entry.submissionSequence ?? null,
                submittedAt: entry.submittedAt || null,
                confirmedAt: entry.confirmedAt || null,
                withdrawnAt: entry.withdrawnAt || null,
                withdrawalType: entry.withdrawalType ?? null,
                expiredAt: entry.expiredAt || null,
                invoiceId: invoice ? String(invoice._id) : null,
                invoice: invoice
                    ? {
                        invoiceId: String(invoice._id),
                        id: String(invoice._id),
                        status: invoice.status,
                        originalFee: invoice.originalFee,
                        discountPercentage: invoice.discountPercentage,
                        discountAmount: invoice.discountAmount,
                        amountDue: invoice.amountDue,
                        amountPaid: invoice.amountPaid,
                        balanceDue: invoice.balanceDue,
                        refundEntitlement: entitlement,
                        refundPercentage: invoice.refundPercentage,
                        refundsPaid: installmentsPaid,
                        refundPaid: installmentsPaid,
                        refundsOutstanding: outstanding,
                        refundDue: outstanding,
                        isVoided: Boolean(
                            invoice.isVoided || invoice.status === "Voided"
                        ),
                        voidReason: invoice.voidReason ?? null
                    }
                    : null
            };
        });

        const pagination = paginationMeta({ page, limit, total });

        return res.status(200).json({
            success: true,
            filters: {
                organizerId,
                eventId,
                organizer: person(organizer),
                event: filteredEvent
                    ? {
                        id: String(filteredEvent._id),
                        code: filteredEvent.code,
                        title: filteredEvent.title,
                        organizerId: String(filteredEvent.organizer),
                        isPublished: Boolean(filteredEvent.isPublished),
                        isCancelled: Boolean(filteredEvent.isCancelled)
                    }
                    : null
            },
            summary: {
                totalEvents: events.length,
                ...finalize(summaryBucket)
            },
            byEvent,
            byOrganizer,
            breakdown: { byEvent, byOrganizer },
            entries: entryRows,
            pagination,
            page: pagination.page,
            limit: pagination.limit,
            total: pagination.total,
            totalPages: pagination.totalPages
        });
    } catch (error) {
        return sendReportError(
            res,
            error,
            "Failed to retrieve the financial report."
        );
    }
};

export default getFinancialReport;
