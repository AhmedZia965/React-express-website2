import mongoose from "mongoose";

import AuditLog from "../../models/AuditLog.js";
import Event from "../../models/Event.js";
import EventCancellation from "../../models/EventCancellation.js";
import EventRegistration from "../../models/EventRegistration.js";
import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import User from "../../models/User.js";
import Venue from "../../models/Venue.js";
import {
    composeInvoiceStatement,
    enrichInvoice,
    formatPayment
} from "../../utils/invoiceStatement.js";
import {
    createReportError,
    formatAuditLog,
    sendReportError
} from "../../utils/adminReports.js";

// GET /api/admin/reports/history?entryId=...   (canonical)
// GET /api/admin/reports/history?reference=... (payment reference,
//   trimmed and case-insensitive via normalizedReference)
// Path aliases: /reports/history/entry/:entryId and
// /reports/history/reference/:reference.
//
// Exactly one lookup key is required. The same entry history is returned
// whichever key found it: the full invoice statement (the participant
// composeInvoiceStatement/enrichInvoice shape) plus entry, event,
// organizer, payer and roster names (ids/names/roles only, no emails),
// payment/refund history, cancellation context and the entry's sanitized
// audit trail. An entry that exists but never reached confirmation
// (draft/waiting/expired, or withdrawn before confirmation) has no
// invoice: it still returns 200 with statement/invoice null and an
// explanatory statementMessage instead of a misleading 404.
const getHistoryReport = async (req, res) => {
    try {
        const rawEntryId = req.params.entryId ?? req.query.entryId;
        const rawReference = req.params.reference ?? req.query.reference;
        const entryId = rawEntryId ? String(rawEntryId).trim() : "";
        const reference = rawReference ? String(rawReference).trim() : "";

        if (entryId && reference) {
            throw createReportError(
                "Provide either entryId or reference, not both.",
                400,
                "HISTORY_LOOKUP_AMBIGUOUS"
            );
        }
        if (!entryId && !reference) {
            throw createReportError(
                "Provide an entryId or a payment reference.",
                400,
                "HISTORY_LOOKUP_REQUIRED"
            );
        }
        if (entryId && !mongoose.Types.ObjectId.isValid(entryId)) {
            throw createReportError(
                "Invalid entry ID.",
                400,
                "INVALID_ENTRY_ID"
            );
        }

        let matchedPayment = null;
        let entry = null;

        if (reference) {
            matchedPayment = await Payment.findOne({
                normalizedReference: reference.toLowerCase()
            }).lean();
            if (!matchedPayment) {
                throw createReportError(
                    "No payment was found for that reference.",
                    404,
                    "PAYMENT_REFERENCE_NOT_FOUND"
                );
            }
            entry = await EventRegistration.findById(
                matchedPayment.entry
            ).lean();
            if (!entry) {
                throw createReportError(
                    "The entry for that payment reference was not found.",
                    404,
                    "ENTRY_NOT_FOUND"
                );
            }
        } else {
            entry = await EventRegistration.findById(entryId).lean();
            if (!entry) {
                throw createReportError(
                    "Entry not found.",
                    404,
                    "ENTRY_NOT_FOUND"
                );
            }
        }

        const [event, invoice] = await Promise.all([
            Event.findById(entry.event).lean(),
            Invoice.findOne({ entry: entry._id }).lean()
        ]);

        const [payments, refunds, cancellation, venue] = await Promise.all([
            Payment.find({ entry: entry._id })
                .sort({ submittedAt: -1, _id: -1 })
                .lean(),
            Refund.find({ entry: entry._id })
                .sort({ recordedAt: -1, _id: -1 })
                .populate("participant", "name role")
                .populate("recordedBy", "name role")
                .populate("payment", "amount reference")
                .lean(),
            event?.isCancelled
                ? EventCancellation.findOne({ event: event._id }).lean()
                : null,
            event?.venue ? Venue.findById(event.venue).lean() : null
        ]);

        // Resolve every person named in the history in one query; only
        // id/name/role/division ever leave this endpoint.
        const personIds = new Set();
        const remember = (id) => {
            if (id) personIds.add(String(id));
        };
        remember(entry.participant);
        remember(entry.captain);
        remember(entry.originalCaptain);
        (entry.members || []).forEach((member) =>
            remember(member.participant)
        );
        (entry.originalMembers || []).forEach((member) =>
            remember(member.participant)
        );
        remember(event?.organizer);
        remember(invoice?.paymentAuthorizedUser);
        (invoice?.participants || []).forEach(remember);
        payments.forEach((payment) => {
            remember(payment.participant);
            remember(payment.reviewedBy);
        });
        remember(cancellation?.cancelledBy);

        const users = personIds.size
            ? await User.find({ _id: { $in: [...personIds] } })
                .select("name role division")
                .lean()
            : [];
        const userById = new Map(
            users.map((user) => [String(user._id), user])
        );
        const person = (id) => {
            if (!id) return null;
            const user = userById.get(String(id));
            return user
                ? {
                    id: String(user._id),
                    name: user.name,
                    role: user.role,
                    division: user.division ?? null
                }
                : { id: String(id), name: null, role: null, division: null };
        };
        const rosterRows = (members = []) => members.map((member) => ({
            participant: person(member.participant),
            participantId: String(member.participant),
            name: person(member.participant)?.name || null,
            division: member.division,
            isCaptain: Boolean(
                entry.captain &&
                String(member.participant) === String(entry.captain)
            )
        }));

        const roster = rosterRows(entry.members || []);
        const originalRoster = rosterRows(entry.originalMembers || []);
        const organizer = person(event?.organizer);
        const payer = person(
            invoice?.paymentAuthorizedUser ||
            entry.captain ||
            entry.participant
        );

        const entryDto = {
            entryId: String(entry._id),
            id: String(entry._id),
            eventId: String(entry.event),
            entryType: entry.entryType,
            teamName: entry.teamName ?? null,
            originalTeamName: entry.originalTeamName ?? null,
            status: entry.status,
            entryStatus: entry.status,
            participant: person(entry.participant),
            captain: person(entry.captain),
            originalCaptain: person(entry.originalCaptain),
            members: roster,
            roster,
            rosterNames: roster
                .map((row) => row.name)
                .filter(Boolean),
            originalMembers: originalRoster,
            originalRoster,
            rosterLocked: Boolean(entry.rosterLocked),
            submissionDivision: entry.submissionDivision ?? null,
            division: entry.submissionDivision ?? null,
            submissionSequence: entry.submissionSequence ?? null,
            submittedAt: entry.submittedAt || null,
            registrationDate: entry.registrationDate || null,
            confirmedAt: entry.confirmedAt || null,
            withdrawnAt: entry.withdrawnAt || null,
            withdrawalReason: entry.withdrawalReason ?? null,
            withdrawalType: entry.withdrawalType ?? null,
            expiredAt: entry.expiredAt || null
        };

        const eventDto = event
            ? {
                eventId: String(event._id),
                id: String(event._id),
                code: event.code,
                eventCode: event.code,
                title: event.title,
                eventTitle: event.title,
                format: event.format,
                fee: event.fee,
                isPublished: Boolean(event.isPublished),
                isCancelled: Boolean(event.isCancelled),
                cancelledAt: event.cancelledAt || null,
                organizerId: String(event.organizer),
                organizer,
                festivalDay: event.festivalDay ?? null,
                venue: venue
                    ? {
                        id: String(venue._id),
                        code: venue.code,
                        name: venue.name,
                        capacity: venue.capacity
                    }
                    : null,
                sessionStart: event.sessionStart || null,
                sessionEnd: event.sessionEnd || null,
                isScheduled: Boolean(event.isScheduled)
            }
            : null;

        const cancellationContext = {
            eventCancelled: Boolean(event?.isCancelled),
            isCancelled: Boolean(event?.isCancelled),
            cancelledAt: event?.cancelledAt || cancellation?.cancelledAt || null,
            reason: cancellation?.reason || null,
            cancelledBy: person(cancellation?.cancelledBy),
            affectedEntries: cancellation?.affectedEntries ?? null,
            scheduleSnapshot: cancellation?.scheduleSnapshot
                ? {
                    festivalDay:
                        cancellation.scheduleSnapshot.festivalDay ?? null,
                    venueCode:
                        cancellation.scheduleSnapshot.venueCode ?? null,
                    venueName:
                        cancellation.scheduleSnapshot.venueName ?? null,
                    sessionStart:
                        cancellation.scheduleSnapshot.sessionStart || null,
                    sessionEnd:
                        cancellation.scheduleSnapshot.sessionEnd || null
                }
                : null
        };

        const withdrawal = entry.withdrawnAt || entry.withdrawalType
            ? {
                withdrawnAt: entry.withdrawnAt || null,
                withdrawalType: entry.withdrawalType ?? null,
                withdrawalReason: entry.withdrawalReason ?? null
            }
            : null;

        // Full participant statement shape when an invoice exists.
        let statement = null;
        let enrichedInvoice = null;
        if (invoice) {
            const options = { payments, refunds, entry, event };
            statement = composeInvoiceStatement(invoice, options);
            enrichedInvoice = enrichInvoice(invoice, options);
        }

        // Sanitized audit trail for this entry and its money records.
        const auditEntityIds = [
            entry._id,
            invoice?._id,
            ...payments.map((payment) => payment._id),
            ...refunds.map((refund) => refund._id)
        ].filter(Boolean);
        const auditLogs = await AuditLog.find({
            entity: { $in: auditEntityIds }
        })
            .sort({ occurredAt: 1, _id: 1 })
            .limit(200)
            .lean();
        const auditActorIds = [
            ...new Set(
                auditLogs
                    .map((log) => log.actor && String(log.actor))
                    .filter(Boolean)
            )
        ];
        const auditActors = auditActorIds.length
            ? await User.find({ _id: { $in: auditActorIds } })
                .select("name role")
                .lean()
            : [];
        const auditActorById = new Map(
            auditActors.map((user) => [
                String(user._id),
                { id: String(user._id), name: user.name, role: user.role }
            ])
        );
        const formattedAuditLogs = auditLogs.map((log) =>
            formatAuditLog(log, {
                event: eventDto
                    ? {
                        id: eventDto.id,
                        code: eventDto.code,
                        title: eventDto.title
                    }
                    : null,
                actor: log.actor
                    ? auditActorById.get(String(log.actor)) || null
                    : null
            })
        );

        const statementMessage = invoice
            ? null
            : "This entry has no invoice because it was never confirmed " +
              `(current status: ${entry.status}). Entry history is ` +
              "returned without a statement.";

        return res.status(200).json({
            success: true,
            message: "Entry history retrieved successfully.",
            lookup: reference
                ? {
                    type: "reference",
                    reference,
                    normalizedReference: reference.toLowerCase(),
                    paymentId: String(matchedPayment._id),
                    entryId: String(entry._id)
                }
                : {
                    type: "entry",
                    entryId: String(entry._id)
                },
            matchedPayment: matchedPayment
                ? formatPayment(matchedPayment, event)
                : null,
            entry: entryDto,
            event: eventDto,
            organizer,
            payer,
            paymentAuthorizedUser: payer,
            roster,
            rosterNames: entryDto.rosterNames,
            hasInvoice: Boolean(invoice),
            invoice: enrichedInvoice,
            statement,
            statementMessage,
            payments: statement
                ? statement.payments
                : payments.map((payment) => formatPayment(payment, event)),
            refunds: statement ? statement.refunds : refunds,
            refundInstallments: statement
                ? statement.refundInstallments
                : refunds,
            cancellationContext,
            withdrawal,
            auditLogs: formattedAuditLogs
        });
    } catch (error) {
        return sendReportError(
            res,
            error,
            "Failed to retrieve the entry history."
        );
    }
};

export default getHistoryReport;
