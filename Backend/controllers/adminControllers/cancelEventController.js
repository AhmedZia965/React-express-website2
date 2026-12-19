
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import EventCancellation from "../../models/EventCancellation.js";
import Attendance from "../../models/Attendance.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";
import Refund from "../../models/Refund.js";

import settleWaitingLists from "../../utils/settleWaitingLists.js";
import createInvoiceForConfirmedEntry from "../../utils/createInvoiceForConfirmedEntry.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const cancelEvent = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { id } = req.params;
        const { reason } = req.body;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            throw createError("Invalid event ID.");
        }

        if (
            typeof reason !== "string" ||
            reason.trim().length < 5 ||
            reason.trim().length > 500
        ) {
            throw createError(
                "Cancellation reason must contain between 5 and 500 characters."
            );
        }

        let responseData;

        await session.withTransaction(async () => {

            // Serialize cancellation with attendance, payment,
            // registration, and scheduling operations.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                {
                    $inc: {
                        registrationVersion: 1,
                        scheduleVersion: 1
                    }
                },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw createError(
                    "Festival has not been configured.",
                    404
                );
            }

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            ).session(session);

            if (
                !festival ||
                !festival.festivalClock ||
                Number.isNaN(new Date(festival.festivalClock).getTime())
            ) {
                throw createError(
                    "Festival clock is unavailable or invalid."
                );
            }

            const currentTime = new Date(festival.festivalClock);

            const event = await Event.findById(id).session(session);

            if (!event) {
                throw createError("Event not found.", 404);
            }

            // An identical retry must not repeat financial,
            // allocation, or notification effects.
            if (event.isCancelled) {
                const existingCancellation =
                    await EventCancellation.findOne({
                        event: event._id
                    }).session(session);

                if (!existingCancellation) {
                    throw createError(
                        "Event cancellation record is missing. Manual review is required.",
                        409
                    );
                }

                responseData = {
                    cancellationId: existingCancellation._id,
                    eventId: event._id,
                    eventCode: event.code,
                    eventTitle: event.title,
                    cancelledAt: existingCancellation.cancelledAt,
                    affectedEntries: existingCancellation.affectedEntries,
                    alreadyCancelled: true
                };

                return;
            }

            const existingCancellation =
                await EventCancellation.findOne({
                    event: event._id
                }).session(session);

            if (existingCancellation) {
                throw createError(
                    "A cancellation record already exists for this event.",
                    409
                );
            }

            if (!event.isPublished) {
                throw createError(
                    "Only published events can be cancelled."
                );
            }

            // Attendance opening is permanent. Even an unfinalized
            // attendance record prevents cancellation.
            const existingAttendance = await Attendance.findOne({
                event: event._id
            }).session(session);

            if (existingAttendance) {
                throw createError(
                    "An event cannot be cancelled after attendance has opened.",
                    409
                );
            }

            // Lock the event against other event-level changes.
            const lockedEvent = await Event.findOneAndUpdate(
                {
                    _id: event._id,
                    isCancelled: false
                },
                {
                    $inc: {
                        registrationVersion: 1,
                        scheduleVersion: 1
                    }
                },
                {
                    new: true,
                    session
                }
            );

            if (!lockedEvent) {
                throw createError(
                    "The event has changed. Please retry the operation.",
                    409
                );
            }

            const venue = lockedEvent.venue
                ? await Venue.findById(
                    lockedEvent.venue
                ).session(session)
                : null;

            // Preserve the original allocation before releasing it.
            const scheduleSnapshot = {
                festivalDay: lockedEvent.festivalDay,
                venue: lockedEvent.venue,
                venueCode: venue?.code || null,
                venueName: venue?.name || null,
                sessionStart: lockedEvent.sessionStart,
                sessionEnd: lockedEvent.sessionEnd,
                scheduleVersion: lockedEvent.scheduleVersion - 1
            };

            const assignedJudges = [
                ...(lockedEvent.assignedJudges || [])
            ];

            const registrations = await EventRegistration.find({
                event: lockedEvent._id
            }).session(session);

            const activeRegistrations = registrations.filter(
                registration =>
                    ["Draft", "Waiting", "Confirmed"].includes(
                        registration.status
                    )
            );

            const registrationBefore = [];

            for (const registration of activeRegistrations) {
                registrationBefore.push({
                    registration,
                    before: {
                        status: registration.status,
                        rosterLocked: registration.rosterLocked,
                        withdrawnAt: registration.withdrawnAt,
                        withdrawalReason: registration.withdrawalReason
                    }
                });

                registration.status = "Withdrawn";
                registration.withdrawnAt = currentTime;
                registration.withdrawalReason = reason.trim();
                registration.withdrawalType = "EventCancellation";
                registration.rosterLocked = false;

                await registration.save({ session });
            }

            // Preserve invitation history while ending every
            // outstanding invitation for this event.
            const pendingInvitations = await TeamInvitation.find({
                event: lockedEvent._id,
                status: "Pending"
            }).session(session);

            for (const invitation of pendingInvitations) {
                const before = {
                    status: invitation.status,
                    expiredAt: invitation.expiredAt
                };

                invitation.status = "Expired";
                invitation.expiredAt = currentTime;

                await invitation.save({ session });

                await AuditLog.create(
                    [{
                        actorType: "User",
                        actor: req.user._id,
                        action: "TeamInvitationExpiredByEventCancellation",
                        entityType: "TeamInvitation",
                        entity: invitation._id,
                        event: lockedEvent._id,
                        occurredAt: currentTime,
                        before,
                        after: {
                            status: invitation.status,
                            expiredAt: invitation.expiredAt
                        },
                        details: {
                            reason: reason.trim()
                        }
                    }],
                    { session }
                );
            }

            // Reconcile any confirmed entry missing its invoice so its
            // statement/refund history exists before voiding. (Entry
            // status was just set to Withdrawn above, so restore it
            // momentarily for invoice issuance.)
            const existingInvoiceEntryIds = new Set(
                (await Invoice.find({ event: lockedEvent._id })
                    .select("entry").session(session))
                    .map((invoice) => invoice.entry.toString())
            );
            for (const item of registrationBefore) {
                if (item.before.status === "Confirmed" &&
                    !existingInvoiceEntryIds.has(
                        item.registration._id.toString())) {
                    item.registration.status = "Confirmed";
                    await createInvoiceForConfirmedEntry(
                        item.registration,
                        lockedEvent,
                        item.registration.confirmedAt || currentTime,
                        session
                    );
                    item.registration.status = "Withdrawn";
                    await item.registration.save({ session });
                }
            }

            // Process every invoice, including invoices belonging
            // to entries withdrawn before this cancellation.
            const invoices = await Invoice.find({
                event: lockedEvent._id
            }).session(session);

            const invoiceIds = invoices.map(invoice => invoice._id);

            // Include payments pointing at this event even if their
            // invoice reference is mismatched/missing, so no pending
            // submission survives cancellation.
            const payments = await Payment.find({
                $or: [
                    ...(invoiceIds.length > 0
                        ? [{ invoice: { $in: invoiceIds } }]
                        : []),
                    { event: lockedEvent._id }
                ]
            }).session(session);

            const refundRecords = invoiceIds.length > 0
                ? await Refund.find({
                    invoice: { $in: invoiceIds }
                }).session(session)
                : [];
            const refundPaidByInvoice = new Map();
            for (const refund of refundRecords) {
                const key = refund.invoice.toString();
                refundPaidByInvoice.set(
                    key,
                    (refundPaidByInvoice.get(key) || 0) + refund.amount
                );
            }

            const paymentsByInvoice = new Map();

            for (const payment of payments) {
                const key = payment.invoice.toString();

                if (!paymentsByInvoice.has(key)) {
                    paymentsByInvoice.set(key, []);
                }

                paymentsByInvoice.get(key).push(payment);
            }

            const invoiceChanges = [];
            let voidedPaymentCount = 0;

            for (const invoice of invoices) {
                const before = {
                    status: invoice.status,
                    amountPaid: invoice.amountPaid,
                    balanceDue: invoice.balanceDue,
                    refundPercentage: invoice.refundPercentage,
                    refundEntitlement: invoice.refundEntitlement,
                    refundPaid: invoice.refundPaid,
                    refundDue: invoice.refundDue,
                    isVoided: invoice.isVoided,
                    voidReason: invoice.voidReason
                };

                const invoicePayments =
                    paymentsByInvoice.get(invoice._id.toString()) || [];

                let verifiedTotal = 0;

                for (const payment of invoicePayments) {
                    if (payment.status === "Verified") {
                        verifiedTotal += payment.amount;
                    }

                    if (payment.status === "Pending") {
                        const paymentBefore = {
                            status: payment.status,
                            voidedAt: payment.voidedAt,
                            voidReason: payment.voidReason
                        };

                        payment.status = "Voided";
                        payment.voidedAt = currentTime;
                        payment.voidedBy = req.user._id;
                        payment.voidReason = "EventCancellation";

                        await payment.save({ session });

                        voidedPaymentCount++;

                        await AuditLog.create(
                            [{
                                actorType: "User",
                                actor: req.user._id,
                                action: "PaymentVoidedByEventCancellation",
                                entityType: "Payment",
                                entity: payment._id,
                                event: lockedEvent._id,
                                occurredAt: currentTime,
                                before: paymentBefore,
                                after: {
                                    status: payment.status,
                                    voidedAt: payment.voidedAt,
                                    voidedBy: payment.voidedBy,
                                    voidReason: payment.voidReason
                                },
                                details: {
                                    invoiceId: invoice._id,
                                    amount: payment.amount
                                }
                            }],
                            { session }
                        );

                        const paymentNotifications =
                            (invoice.participants || []).map(recipient => ({
                                recipient,
                                actor: req.user._id,
                                event: lockedEvent._id,
                                entry: invoice.entry,
                                eventCode: lockedEvent.code,
                                teamName: invoice.teamName,
                                action: "PaymentVoided",
                                title: "Payment voided",
                                message:
                                    `Your pending payment of PKR ${payment.amount} for ${lockedEvent.title} was voided because the event was cancelled.`,
                                details: {
                                    paymentId: payment._id,
                                    invoiceId: invoice._id,
                                    amount: payment.amount,
                                    reason: "EventCancellation"
                                },
                                occurredAt: currentTime,
                                notificationKey:
                                    `${payment._id}:PaymentVoided:${recipient}`
                            }));

                        if (paymentNotifications.length > 0) {
                            await Notification.create(
                                paymentNotifications,
                                { session, ordered: true }
                            );
                        }
                    }
                }

                if (
                    !Number.isSafeInteger(verifiedTotal) ||
                    verifiedTotal < 0
                ) {
                    throw createError(
                        "Verified payment total is invalid. Manual review is required.",
                        409
                    );
                }

                // Already-refunded total comes from installment
                // records, not the stored cache.
                const refundPaid =
                    refundPaidByInvoice.get(invoice._id.toString()) || 0;
                const overRefundedAmount = Math.max(
                    0, refundPaid - verifiedTotal);

                // Cancellation replaces every previous entitlement
                // with 100% of all verified payments, deducting
                // installments already paid.
                invoice.refundPercentage = 100;
                invoice.refundEntitlement = verifiedTotal;
                invoice.refundPaid = refundPaid;
                invoice.refundDue = Math.max(
                    0,
                    verifiedTotal - refundPaid
                );

                invoice.status = "Voided";
                invoice.balanceDue = 0;
                invoice.isVoided = true;
                invoice.voidedAt = currentTime;
                invoice.voidReason = "EventCancellation";

                await invoice.save({ session });

                const after = {
                    status: invoice.status,
                    amountPaid: invoice.amountPaid,
                    balanceDue: invoice.balanceDue,
                    refundPercentage: invoice.refundPercentage,
                    refundEntitlement: invoice.refundEntitlement,
                    refundPaid: invoice.refundPaid,
                    refundDue: invoice.refundDue,
                    isVoided: invoice.isVoided,
                    voidedAt: invoice.voidedAt,
                    voidReason: invoice.voidReason
                };

                await AuditLog.create(
                    [{
                        actorType: "User",
                        actor: req.user._id,
                        action: "InvoiceUpdatedByEventCancellation",
                        entityType: "Invoice",
                        entity: invoice._id,
                        event: lockedEvent._id,
                        occurredAt: currentTime,
                        before,
                        after,
                        details: {
                            verifiedPaymentTotal: verifiedTotal,
                            previousRefundPaid: before.refundPaid,
                            recordedRefundPaid: refundPaid,
                            overRefundedAmount
                        }
                    }],
                    { session }
                );

                const entitlementChanged =
                    before.refundPercentage !== invoice.refundPercentage ||
                    before.refundEntitlement !== invoice.refundEntitlement ||
                    before.refundDue !== invoice.refundDue;

                if (entitlementChanged) {
                    const refundNotifications =
                        (invoice.participants || []).map(recipient => ({
                            recipient,
                            actor: req.user._id,
                            event: lockedEvent._id,
                            entry: invoice.entry,
                            eventCode: lockedEvent.code,
                            teamName: invoice.teamName,
                            action: "RefundEntitlementUpdated",
                            title: "Refund entitlement updated",
                            message:
                                `Your refund entitlement for ${lockedEvent.title} has been updated to PKR ${invoice.refundEntitlement}. Remaining refundable amount: PKR ${invoice.refundDue}.`,
                            details: {
                                invoiceId: invoice._id,
                                previousEntitlement: before.refundEntitlement,
                                refundEntitlement: invoice.refundEntitlement,
                                refundPaid: invoice.refundPaid,
                                refundDue: invoice.refundDue,
                                refundPercentage: 100,
                                reason: "EventCancellation"
                            },
                            occurredAt: currentTime,
                            notificationKey:
                                `${invoice._id}:EventCancellationRefund:${recipient}`
                        }));

                    if (refundNotifications.length > 0) {
                        await Notification.create(
                            refundNotifications,
                            { session, ordered: true }
                        );
                    }
                }

                invoiceChanges.push({
                    invoiceId: invoice._id,
                    entryId: invoice.entry,
                    verifiedPaymentTotal: verifiedTotal,
                    refundEntitlement: invoice.refundEntitlement,
                    refundPaid: invoice.refundPaid,
                    refundDue: invoice.refundDue,
                    overRefundedAmount
                });
            }

            // Void pending payments that point at this event but whose
            // invoice is not one of this event's invoices (mismatched or
            // legacy records), so nothing remains awaiting review.
            const eventInvoiceIds = new Set(
                invoiceIds.map((id) => id.toString())
            );
            for (const payment of payments) {
                if (payment.status !== "Pending" ||
                    eventInvoiceIds.has(payment.invoice.toString())) {
                    continue;
                }
                const paymentBefore = {
                    status: payment.status,
                    voidedAt: payment.voidedAt,
                    voidReason: payment.voidReason
                };
                payment.status = "Voided";
                payment.voidedAt = currentTime;
                payment.voidedBy = req.user._id;
                payment.voidReason = "EventCancellation";
                await payment.save({ session });
                voidedPaymentCount++;
                await AuditLog.create(
                    [{
                        actorType: "User",
                        actor: req.user._id,
                        action: "PaymentVoidedByEventCancellation",
                        entityType: "Payment",
                        entity: payment._id,
                        event: lockedEvent._id,
                        occurredAt: currentTime,
                        before: paymentBefore,
                        after: {
                            status: payment.status,
                            voidedAt: payment.voidedAt,
                            voidedBy: payment.voidedBy,
                            voidReason: payment.voidReason
                        },
                        details: {
                            invoiceId: payment.invoice,
                            amount: payment.amount,
                            orphanedInvoiceReference: true
                        }
                    }],
                    { session }
                );
                await Notification.create(
                    [{
                        recipient: payment.participant,
                        actor: req.user._id,
                        event: lockedEvent._id,
                        entry: payment.entry,
                        eventCode: lockedEvent.code,
                        action: "PaymentVoided",
                        title: "Payment voided",
                        message:
                            `Your pending payment of PKR ${payment.amount} for ${lockedEvent.title} was voided because the event was cancelled.`,
                        details: {
                            paymentId: payment._id,
                            invoiceId: payment.invoice,
                            amount: payment.amount,
                            reason: "EventCancellation"
                        },
                        occurredAt: currentTime,
                        notificationKey:
                            `${payment._id}:PaymentVoided:${payment.participant}`
                    }],
                    { session, ordered: true }
                );
            }

            // Collect every person affected by the cancellation,
            // including existing invoice holders and pending invitees.
            const affectedRecipients = new Map();

            for (const registration of registrations) {
                if (registration.participant) {
                    affectedRecipients.set(
                        registration.participant.toString(),
                        {
                            recipient: registration.participant,
                            entry: registration._id,
                            teamName: registration.teamName
                        }
                    );
                }

                for (const member of registration.members || []) {
                    if (member.participant) {
                        affectedRecipients.set(
                            member.participant.toString(),
                            {
                                recipient: member.participant,
                                entry: registration._id,
                                teamName: registration.teamName
                            }
                        );
                    }
                }
            }

            for (const invoice of invoices) {
                for (const participant of invoice.participants || []) {
                    affectedRecipients.set(
                        participant.toString(),
                        {
                            recipient: participant,
                            entry: invoice.entry,
                            teamName: invoice.teamName
                        }
                    );
                }
            }

            for (const invitation of pendingInvitations) {
                affectedRecipients.set(
                    invitation.recipient.toString(),
                    {
                        recipient: invitation.recipient,
                        entry: invitation.team,
                        teamName: invitation.teamName
                    }
                );
            }

            // The organizer and released judges are affected too.
            const staffRecipients = [
                { recipient: lockedEvent.organizer, role: "Organizer" },
                ...assignedJudges.map((judge) => ({
                    recipient: judge, role: "Judge"
                }))
            ].filter((item) => item.recipient);

            const cancellation = new EventCancellation({
                event: lockedEvent._id,
                eventCode: lockedEvent.code,
                eventTitle: lockedEvent.title,
                description: lockedEvent.description || "",
                format: lockedEvent.format,
                reason: reason.trim(),
                cancelledBy: req.user._id,
                cancelledAt: currentTime,
                scheduleSnapshot,
                assignedJudges,
                affectedEntries: activeRegistrations.length
            });

            await cancellation.save({ session });

            const eventBefore = {
                isCancelled: lockedEvent.isCancelled,
                cancelledAt: lockedEvent.cancelledAt,
                cancellation: lockedEvent.cancellation,
                isScheduled: lockedEvent.isScheduled,
                festivalDay: lockedEvent.festivalDay,
                venue: lockedEvent.venue,
                sessionStart: lockedEvent.sessionStart,
                sessionEnd: lockedEvent.sessionEnd,
                assignedJudges: assignedJudges
            };

            // Release the allocation and permanently close the event.
            lockedEvent.isCancelled = true;
            lockedEvent.cancelledAt = currentTime;
            lockedEvent.cancellation = cancellation._id;
            lockedEvent.isScheduled = false;
            lockedEvent.festivalDay = null;
            lockedEvent.venue = null;
            lockedEvent.sessionStart = null;
            lockedEvent.sessionEnd = null;
            lockedEvent.assignedJudges = [];

            await lockedEvent.save({ session });

            const eventAfter = {
                isCancelled: lockedEvent.isCancelled,
                cancelledAt: lockedEvent.cancelledAt,
                cancellation: lockedEvent.cancellation,
                isScheduled: lockedEvent.isScheduled,
                festivalDay: lockedEvent.festivalDay,
                venue: lockedEvent.venue,
                sessionStart: lockedEvent.sessionStart,
                sessionEnd: lockedEvent.sessionEnd,
                assignedJudges: lockedEvent.assignedJudges
            };

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    action: "EventCancelled",
                    entityType: "Event",
                    entity: lockedEvent._id,
                    event: lockedEvent._id,
                    occurredAt: currentTime,
                    before: eventBefore,
                    after: eventAfter,
                    details: {
                        cancellationId: cancellation._id,
                        reason: reason.trim(),
                        affectedEntries: activeRegistrations.length,
                        affectedRecipients: affectedRecipients.size,
                        expiredInvitations: pendingInvitations.length,
                        affectedInvoices: invoices.length,
                        releasedVenue: scheduleSnapshot.venue,
                        releasedJudges: assignedJudges
                    }
                }],
                { session }
            );

            // Audit all active entries withdrawn by cancellation.
            const entryAuditLogs = registrationBefore.map(item => ({
                actorType: "User",
                actor: req.user._id,
                action: "EntryWithdrawnByEventCancellation",
                entityType: "EventRegistration",
                entity: item.registration._id,
                event: lockedEvent._id,
                occurredAt: currentTime,
                before: item.before,
                after: {
                    status: item.registration.status,
                    rosterLocked: item.registration.rosterLocked,
                    withdrawnAt: item.registration.withdrawnAt,
                    withdrawalReason: item.registration.withdrawalReason
                },
                details: {
                    cancellationId: cancellation._id
                }
            }));

            if (entryAuditLogs.length > 0) {
                await AuditLog.create(entryAuditLogs, { session, ordered: true });
            }

            // Notify every affected entrant exactly once per event.
            const cancellationNotifications = [
                ...affectedRecipients.values()
            ].map(item => ({
                recipient: item.recipient,
                actor: req.user._id,
                event: lockedEvent._id,
                entry: item.entry,
                eventCode: lockedEvent.code,
                teamName: item.teamName,
                action: "EventCancelled",
                title: "Event cancelled",
                message:
                    `${lockedEvent.title} (${lockedEvent.code}) has been cancelled. Reason: ${reason.trim()}`,
                details: {
                    cancellationId: cancellation._id,
                    reason: reason.trim(),
                    cancelledAt: currentTime
                },
                occurredAt: currentTime,
                notificationKey:
                    `${lockedEvent._id}:EventCancelled:${item.recipient}`
            }));

            if (cancellationNotifications.length > 0) {
                await Notification.create(
                    cancellationNotifications,
                    { session, ordered: true }
                );
            }

            const staffNotifications = staffRecipients
                .filter((item) =>
                    !affectedRecipients.has(item.recipient.toString()))
                .map((item) => ({
                    recipient: item.recipient,
                    actor: req.user._id,
                    event: lockedEvent._id,
                    entry: null,
                    eventCode: lockedEvent.code,
                    teamName: null,
                    action: "EventCancelled",
                    title: "Event cancelled",
                    message: item.role === "Organizer"
                        ? `Your event ${lockedEvent.title} (${lockedEvent.code}) has been cancelled by the administrator. Reason: ${reason.trim()}`
                        : `You have been released from judging ${lockedEvent.title} (${lockedEvent.code}) because the event was cancelled. Reason: ${reason.trim()}`,
                    details: {
                        cancellationId: cancellation._id,
                        reason: reason.trim(),
                        cancelledAt: currentTime,
                        recipientRole: item.role,
                        releasedVenue: scheduleSnapshot.venue,
                        releasedJudges: assignedJudges
                    },
                    occurredAt: currentTime,
                    notificationKey:
                        `${lockedEvent._id}:EventCancelled:${item.recipient}`
                }));

            if (staffNotifications.length > 0) {
                await Notification.create(
                    staffNotifications,
                    { session, ordered: true }
                );
            }

            // Fill vacancies in other eligible events.
            // The settlement utility excludes cancelled events.
            const waitingListResult = await settleWaitingLists(
                currentTime,
                session
            );

            responseData = {
                cancellationId: cancellation._id,
                eventId: lockedEvent._id,
                eventCode: lockedEvent.code,
                eventTitle: lockedEvent.title,
                cancelledAt: currentTime,
                reason: reason.trim(),
                affectedEntries: activeRegistrations.length,
                expiredInvitations: pendingInvitations.length,
                affectedInvoices: invoices.length,
                voidedPayments: voidedPaymentCount,
                releasedVenue: scheduleSnapshot.venue,
                releasedJudges: assignedJudges,
                affectedRecipients: affectedRecipients.size,
                notifiedOrganizer: staffRecipients.some(
                    (item) => item.role === "Organizer"),
                notifiedJudges: staffRecipients
                    .filter((item) => item.role === "Judge")
                    .map((item) => item.recipient),
                invoices: invoiceChanges,
                waitingListSettlement: waitingListResult,
                alreadyCancelled: false
            };
        });

        return res.status(200).json({
            success: true,
            message: responseData.alreadyCancelled
                ? "This event was already cancelled. No additional changes were made."
                : "Event cancelled successfully.",
            cancellation: responseData
        });

    } catch (error) {
        console.error("Cancel event error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to cancel event."
        });

    } finally {
        await session.endSession();
    }
};

export default cancelEvent;
