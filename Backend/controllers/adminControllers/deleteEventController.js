
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Notification from "../../models/Notification.js";
import Attendance from "../../models/Attendance.js";
import Festival from "../../models/Festival.js";
import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import EventCancellation from "../../models/EventCancellation.js";
import AuditLog from "../../models/AuditLog.js";

const deleteEvent = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

        let deletedEvent = null;

        await session.withTransaction(async () => {
            // Serialize against attendance opening (which takes the
            // same festival lock). The festival must be configured:
            // the deletion audit is stamped with the festival clock,
            // never the system clock, so fail before any mutation.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                const error = new Error("Festival has not been configured.");
                error.statusCode = 404;
                throw error;
            }

            const event = await Event.findById(id).session(session);

            if (!event) {
                const error = new Error("Event not found.");
                error.statusCode = 404;
                throw error;
            }

            const attendance = await Attendance.findOne({
                event: id
            }).session(session);

            if (attendance) {
                const error = new Error(
                    "An event cannot be deleted after attendance has opened."
                );
                error.statusCode = 409;
                throw error;
            }

            // Permanent deletion is only for draft events with no
            // financial/cancellation history. Published or cancelled
            // events, and anything with entries that were confirmed or
            // waiting, invoices, payments or refunds, must be
            // cancelled instead so history is preserved.
            const [invoiceCount, paymentCount, refundCount,
                cancellation, activeEntryCount] = await Promise.all([
                Invoice.countDocuments({ event: id }).session(session),
                Payment.countDocuments({ event: id }).session(session),
                Refund.countDocuments({ event: id }).session(session),
                EventCancellation.findOne({ event: id }).session(session),
                EventRegistration.countDocuments({
                    event: id,
                    status: { $in: ["Confirmed", "Waiting"] }
                }).session(session)
            ]);

            if (event.isPublished || event.isCancelled || cancellation ||
                invoiceCount > 0 || paymentCount > 0 || refundCount > 0 ||
                activeEntryCount > 0) {
                const error = new Error(
                    event.isCancelled
                        ? "A cancelled event cannot be deleted; its cancellation and financial history must be preserved."
                        : "A published event or an event with entries/payments cannot be deleted. Cancel it instead so history is preserved."
                );
                error.statusCode = 409;
                error.code = "EVENT_DELETE_FORBIDDEN";
                throw error;
            }

            const registrations = await EventRegistration.find({
                event: id
            })
                .select("_id")
                .session(session);

            const registrationIds = registrations.map(
                registration => registration._id
            );

            const invitations = await TeamInvitation.find({
                $or: [
                    { event: id },
                    { team: { $in: registrationIds } }
                ]
            })
                .select("_id")
                .session(session);

            const invitationIds = invitations.map(
                invitation => invitation._id
            );

            // Preserve notification history but remove references
            // to the records being deleted.
            await Notification.updateMany(
                {
                    $or: [
                        { event: id },
                        { entry: { $in: registrationIds } },
                        { invitation: { $in: invitationIds } }
                    ]
                },
                {
                    $set: {
                        event: null,
                        entry: null,
                        invitation: null
                    }
                },
                { session }
            );

            // Delete related team invitations.
            await TeamInvitation.deleteMany(
                {
                    $or: [
                        { event: id },
                        { team: { $in: registrationIds } }
                    ]
                },
                { session }
            );

            // Delete registrations belonging to this event.
            await EventRegistration.deleteMany(
                { event: id },
                { session }
            );

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            ).session(session);
            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: "Admin",
                    action: "DraftEventDeleted",
                    entityType: "Event",
                    entity: event._id,
                    event: event._id,
                    occurredAt: festival.festivalClock,
                    before: {
                        code: event.code,
                        title: event.title,
                        isPublished: event.isPublished,
                        isCancelled: event.isCancelled
                    },
                    after: null,
                    details: {
                        deletedRegistrations: registrationIds.length,
                        deletedInvitations: invitationIds.length
                    }
                }],
                { session }
            );

            // Finally delete the event.
            await Event.deleteOne(
                { _id: id },
                { session }
            );

            deletedEvent = {
                title: event.title,
                code: event.code
            };
        });

        return res.status(200).json({
            success: true,
            message: `Event "${deletedEvent.title}" (${deletedEvent.code}) was deleted successfully.`,
            event: deletedEvent
        });

    } catch (error) {
        console.error("Delete event error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to delete event."
        });

    } finally {
        await session.endSession();
    }
};

export default deleteEvent;
