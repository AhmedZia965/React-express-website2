
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";
import Attendance from "../../models/Attendance.js";

import settleWaitingLists from "../../utils/settleWaitingLists.js";
import processWithdrawalRefund from "../../utils/processWithdrawalRefund.js";

const withdrawEntryOrganizer = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        let responseData = null;

        await session.withTransaction(async () => {
            const festival = await Festival.findOneAndUpdate(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { new: true, session }
            );

            if (!festival) {
                throw new Error("Festival configuration was not found.");
            }

            const { id, registrationId } = req.params;
            const reason = req.body.reason?.trim();

            if (
                !mongoose.Types.ObjectId.isValid(id) ||
                !mongoose.Types.ObjectId.isValid(registrationId)
            ) {
                throw new Error("Invalid event or registration ID.");
            }

            if (
                typeof reason !== "string" ||
                reason.length < 5 ||
                reason.length > 500
            ) {
                throw new Error("Withdrawal reason must be between 5 and 500 characters.");
            }

            const entry = await EventRegistration.findOne({
                _id: registrationId,
                event: id,
                status: { $in: ["Confirmed", "Waiting"] }
            }).session(session);

            if (!entry) {
                throw new Error("Active registration was not found.");
            }

            const event = await Event.findOneAndUpdate(
                {
                    _id: id,
                    organizer: req.user._id,
                    isCancelled: { $ne: true }
                },
                { $inc: { registrationVersion: 1 } },
                { new: true, session }
            );

            if (!event) {
                throw new Error("Event was not found, is cancelled, or does not belong to you.");
            }

            const currentTime = new Date(festival.festivalClock);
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


            if (
                !event.openingTime ||
                !event.closingTime ||
                currentTime < new Date(event.openingTime) ||
                currentTime >= new Date(event.closingTime)
            ) {
                throw new Error("Entries can only be withdrawn while registration is open.");
            }

            const previousStatus = entry.status;

            const beforeEntry = {
                status: entry.status,
                withdrawalReason: entry.withdrawalReason || null,
                withdrawnAt: entry.withdrawnAt || null
            };

            entry.status = "Withdrawn";
            entry.withdrawnAt = currentTime;
            entry.withdrawalReason = reason;

            if (entry.entryType === "Team") {
                entry.rosterLocked = false;
            }

            await entry.save({ session });

            const refund = await processWithdrawalRefund({
                entry,
                event,
                actor: req.user._id,
                currentTime,
                reason: "OrganizerWithdrawal",
                session
            });

            await AuditLog.create(
                [
                    {
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: "Organizer",
                        action: "OrganizerWithdrawal",
                        entityType: "EventRegistration",
                        entity: entry._id,
                        event: event._id,
                        occurredAt: currentTime,
                        before: beforeEntry,
                        after: {
                            status: entry.status,
                            withdrawalReason: entry.withdrawalReason,
                            withdrawnAt: entry.withdrawnAt,
                            refundEntitlement: refund.refundEntitlement,
                            refundDue: refund.refundDue
                        },
                        details: {
                            reason,
                            refundPercentage: 100
                        }
                    }
                ],
                { session }
            );

            const recipients = entry.entryType === "Team"
                ? [...new Set([
                    String(entry.participant),
                    ...(entry.members || []).map(member =>
                        String(member.participant)
                    )
                ])]
                : [String(entry.participant)];

            for (const recipient of recipients) {
                await Notification.create(
                    [
                        {
                            recipient,
                            actor: req.user._id,
                            event: event._id,
                            entry: entry._id,
                            eventCode: event.code,
                            teamName: entry.teamName || null,
                            action: "EntryWithdrawn",
                            title: "Entry withdrawn by organizer",
                            message: `Your entry for ${event.title} was withdrawn by the organizer. Reason: ${reason}`,
                            notificationKey: `${entry._id}:OrganizerEntryWithdrawn:${recipient}`,
                            occurredAt: currentTime
                        }
                    ],
                    { session }
                );

                if (refund.invoice) {
                    await Notification.create(
                        [
                            {
                                recipient,
                                actor: req.user._id,
                                event: event._id,
                                entry: entry._id,
                                eventCode: event.code,
                                teamName: entry.teamName || null,
                                action: "RefundEntitlementUpdated",
                                title: "Refund entitlement updated",
                                message: `Your entry for ${event.title} was withdrawn by the organizer. The refund entitlement is 100% of verified payments. Refund due: PKR ${refund.refundDue}.`,
                                notificationKey: `${entry._id}:OrganizerRefundEntitlement:${recipient}`,
                                occurredAt: currentTime
                            }
                        ],
                        { session }
                    );
                }
            }

            const settlement = await settleWaitingLists(currentTime, session);

            responseData = {
                success: true,
                message: "Entry withdrawn successfully by organizer.",
                registration: {
                    registrationId: entry._id,
                    eventCode: event.code,
                    status: entry.status,
                    previousStatus,
                    withdrawnAt: entry.withdrawnAt,
                    withdrawalReason: entry.withdrawalReason
                },
                refund: {
                    refundPercentage: refund.refundPercentage,
                    refundEntitlement: refund.refundEntitlement,
                    refundPaid: refund.refundPaid,
                    refundDue: refund.refundDue
                },
                promotedCount: settlement?.promotedCount || 0
            };
        });

        return res.status(200).json(responseData);
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to withdraw entry."
        });
    } finally {
        await session.endSession();
    }
};

export default withdrawEntryOrganizer;
