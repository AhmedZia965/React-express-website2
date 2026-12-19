
import mongoose from "mongoose";

import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";
import Attendance from "../../models/Attendance.js";
import Invoice from "../../models/Invoice.js";
import Refund from "../../models/Refund.js";

import settleWaitingLists from "../../utils/settleWaitingLists.js";
import processWithdrawalRefund from "../../utils/processWithdrawalRefund.js";

const withdrawEntry = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { registrationId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(registrationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid registration ID."
            });
        }

        let responseData;

        await session.withTransaction(async () => {

            // Lock the festival against simultaneous allowance changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw new Error("Festival has not been configured.");
            }

            const entry = await EventRegistration.findById(
                registrationId
            ).session(session);

            if (!entry) {
                throw new Error("Registration not found.");
            }

            const isIndividual =
                entry.entryType === "Individual" &&
                entry.participant?.toString() === req.user._id.toString();

            const isTeamCaptain =
                entry.entryType === "Team" &&
                [entry.captain, entry.originalCaptain, entry.participant]
                    .filter(Boolean)
                    .some(id => id.toString() === req.user._id.toString());

            if (!isIndividual && !isTeamCaptain) {
                throw new Error(
                    "Only the participant or team captain can withdraw this entry."
                );
            }

            // Identical retry: an already-withdrawn entry returns the
            // recorded outcome with no repeated refund, notification
            // or settlement effects, even after the window closes.
            if (entry.status === "Withdrawn") {
                const event = await Event.findById(entry.event)
                    .session(session);
                const invoice = await Invoice.findOne({
                    entry: entry._id
                }).session(session);
                const refundPaid = invoice
                    ? (await Refund.find({ invoice: invoice._id })
                        .session(session))
                        .reduce((total, r) => total + r.amount, 0)
                    : 0;
                responseData = {
                    registrationId: entry._id,
                    eventCode: event?.code || null,
                    previousStatus: "Withdrawn",
                    status: entry.status,
                    withdrawnAt: entry.withdrawnAt,
                    withdrawalType: entry.withdrawalType || null,
                    withdrawalReason: entry.withdrawalReason || null,
                    alreadyWithdrawn: true,
                    idempotentReplay: true,
                    refund: invoice ? {
                        invoiceId: invoice._id,
                        refundPercentage: invoice.refundPercentage,
                        refundEntitlement: invoice.refundEntitlement,
                        refundPaid,
                        refundDue: Math.max(
                            0, invoice.refundEntitlement - refundPaid)
                    } : null,
                    promotedCount: 0
                };
                return;
            }

            if (!["Confirmed", "Waiting"].includes(entry.status)) {
                throw new Error(
                    "This registration cannot be withdrawn."
                );
            }

            // Lock the event before changing its registration capacity.
            const eventLock = await Event.updateOne(
                { _id: entry.event },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Event not found.");
            }

            const event = await Event.findById(entry.event).session(session);

            if (!event) {
                throw new Error("Event not found.");
            }

            if (event.isCancelled) {
                throw new Error("This event has been cancelled.");
            }
            // Opening attendance freezes the roster, even if the
            // festival clock is later moved back into the window.
            const attendance = await Attendance.findOne({
                event: event._id
            }).session(session);
            if (attendance) {
                throw new Error(
                    "Entries cannot be withdrawn after attendance has opened."
                );
            }


            const festival = await Festival.findOne().session(session);

            if (!festival) {
                throw new Error("Festival has not been configured.");
            }

            const currentTime = festival.festivalClock;

            if (
                currentTime < event.openingTime ||
                currentTime >= event.closingTime
            ) {
                throw new Error(
                    "Registration withdrawal is not allowed at this time."
                );
            }

            const previousStatus = entry.status;

            entry.status = "Withdrawn";
            entry.withdrawnAt = currentTime;
            entry.withdrawalType = "Voluntary";

            if (entry.entryType === "Team") {
                entry.rosterLocked = false;
            }

            await entry.save({ session });

            // Calculate and preserve the voluntary withdrawal refund.
            const refundResult = await processWithdrawalRefund({
                entry,
                event,
                actor: req.user._id,
                currentTime,
                reason: "VoluntaryWithdrawal",
                previousStatus,
                session
            });

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    action: "ParticipantWithdrawal",
                    entityType: "EventRegistration",
                    entity: entry._id,
                    event: event._id,
                    occurredAt: currentTime,
                    before: {
                        status: previousStatus
                    },
                    after: {
                        status: entry.status,
                        withdrawnAt: entry.withdrawnAt,
                        withdrawalType: entry.withdrawalType,
                        refundEntitlement: refundResult.refundEntitlement,
                        refundDue: refundResult.refundDue
                    },
                    details: {
                        refundPercentage: refundResult.refundPercentage,
                        verifiedTotal: refundResult.verifiedTotal,
                        invoiceId: refundResult.invoiceId
                    }
                }],
                { session }
            );

            const roster = entry.originalMembers?.length
                ? entry.originalMembers
                : entry.members || [];
            const recipients = entry.entryType === "Team"
                ? [
                    ...new Set([
                        entry.participant?.toString(),
                        ...roster.map(member =>
                            member.participant.toString()
                        )
                    ].filter(Boolean))
                ]
                : [entry.participant.toString()];

            const notifications = recipients.map(recipient => ({
                recipient,
                actor: req.user._id,
                event: event._id,
                entry: entry._id,
                eventCode: event.code,
                teamName: entry.teamName,
                action: "EntryWithdrawn",
                title: "Registration withdrawn",
                message: entry.entryType === "Team"
                    ? `The entry for team ${entry.teamName} has been withdrawn from ${event.title}.`
                    : `Your registration for ${event.title} has been withdrawn.`,
                details: {
                    refundEntitlement: refundResult.refundEntitlement,
                    refundDue: refundResult.refundDue
                },
                occurredAt: currentTime,
                notificationKey:
                    `${entry._id}:EntryWithdrawn:${recipient}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, { session, ordered: true });
            }

            // Fill vacancies across all events that are still open.
            const settlementResult = await settleWaitingLists(
                currentTime,
                session
            );

            responseData = {
                registrationId: entry._id,
                eventCode: event.code,
                previousStatus,
                status: entry.status,
                withdrawnAt: entry.withdrawnAt,
                withdrawalType: entry.withdrawalType,
                alreadyWithdrawn: false,
                refund: refundResult,
                promotedCount: settlementResult.promotedCount
            };
        });

        return res.status(200).json({
            success: true,
            message: responseData.alreadyWithdrawn
                ? "This registration was already withdrawn. No additional changes were made."
                : "Registration withdrawn successfully.",
            idempotentReplay: Boolean(responseData.idempotentReplay),
            registration: responseData
        });

    } catch (error) {
        console.error("Withdraw entry error:", error);

        return res.status(error.statusCode || 400).json({
            success: false,
            code: error.code || undefined,
            message: error.message || "Failed to withdraw registration."
        });

    } finally {
        await session.endSession();
    }
};

export default withdrawEntry;
