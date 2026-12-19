
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Notification from "../../models/Notification.js";
import Attendance from "../../models/Attendance.js";
import Festival from "../../models/Festival.js";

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
            // same festival lock) when a festival is configured.
            await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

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
