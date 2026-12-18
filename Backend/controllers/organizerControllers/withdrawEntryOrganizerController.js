
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

import settleWaitingLists from "../../utils/settleWaitingLists.js";

const withdrawEntryOrganizer = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { registrationId } = req.params;
        const { reason } = req.body;

        if (!mongoose.Types.ObjectId.isValid(registrationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid registration ID."
            });
        }

        if (
            !reason ||
            typeof reason !== "string" ||
            reason.trim().length < 5 ||
            reason.trim().length > 500
        ) {
            return res.status(400).json({
                success: false,
                message: "Withdrawal reason must contain 5 to 500 characters."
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

            if (!["Confirmed", "Waiting"].includes(entry.status)) {
                throw new Error("This entry cannot be withdrawn.");
            }

            // Verify that the event belongs to this organizer.
            const event = await Event.findOne({
                _id: entry.event,
                organizer: req.user._id
            }).session(session);

            if (!event) {
                throw new Error(
                    "Event not found or you are not authorized to withdraw this entry."
                );
            }

            // Lock the event before changing registration capacity.
            const eventLock = await Event.updateOne(
                { _id: event._id },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Event not found.");
            }

            const festival = await Festival.findOne().session(session);

            if (
                !festival ||
                festival.festivalClock < event.openingTime ||
                festival.festivalClock >= event.closingTime
            ) {
                throw new Error("Event registration is closed.");
            }

            const previousStatus = entry.status;
            const withdrawalTime = festival.festivalClock;

            entry.status = "Withdrawn";
            entry.withdrawnAt = withdrawalTime;
            entry.withdrawalReason = reason.trim();

            // A withdrawn team becomes editable again.
            if (entry.entryType === "Team") {
                entry.rosterLocked = false;
            }

            await entry.save({ session });

            const recipientIds = entry.entryType === "Team"
                ? entry.members.map(member => member.participant)
                : [entry.participant];

            const uniqueRecipients = [
                ...new Map(
                    recipientIds.map(id => [id.toString(), id])
                ).values()
            ];

            const notifications = uniqueRecipients.map(recipient => ({
                recipient,
                actor: req.user._id,
                event: event._id,
                entry: entry._id,
                eventCode: event.code,
                teamName: entry.teamName,
                action: "EntryWithdrawn",
                title: "Entry withdrawn by organizer",
                message: `Your entry for ${event.title} was withdrawn by the organizer. Reason: ${reason.trim()}`,
                details: {
                    withdrawalReason: reason.trim()
                },
                occurredAt: withdrawalTime,
                notificationKey:
                    `${entry._id}:OrganizerEntryWithdrawn:${recipient}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, { session });
            }

            // Settle eligible waiting entries across all open events.
            const settlementResult = await settleWaitingLists(
                withdrawalTime,
                session
            );

            responseData = {
                registrationId: entry._id,
                eventCode: event.code,
                status: entry.status,
                previousStatus,
                withdrawalReason: entry.withdrawalReason,
                withdrawnAt: entry.withdrawnAt,
                promotedCount: settlementResult.promotedCount
            };
        });

        return res.status(200).json({
            success: true,
            message: "Entry withdrawn successfully by organizer.",
            registration: responseData
        });

    } catch (error) {
        console.error("Organizer withdraw entry error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to withdraw entry."
        });

    } finally {
        await session.endSession();
    }
};

export default withdrawEntryOrganizer;
