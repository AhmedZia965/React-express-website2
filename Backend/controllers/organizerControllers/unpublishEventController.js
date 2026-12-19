
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Attendance from "../../models/Attendance.js";
import AuditLog from "../../models/AuditLog.js";

const unpublishEvent = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                code: "INVALID_EVENT_ID",
                message: "Invalid event ID."
            });
        }

        const event = await Event.findOne({
            _id: req.params.id,
            organizer: req.user._id
        });

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found or you do not own this event."
            });
        }

        if (event.isCancelled) {
            return res.status(409).json({
                success: false,
                message: "A cancelled event cannot be unpublished."
            });
        }

        if (!event.isPublished) {
            return res.status(200).json({
                success: true,
                message: "Event is already unpublished.",
                idempotentReplay: true,
                event
            });
        }

        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(400).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const currentTime = festival.festivalClock;

        if (currentTime >= event.openingTime) {
            return res.status(400).json({
                success: false,
                message: "An event cannot be unpublished after it opens."
            });
        }

        const attendance = await Attendance.findOne({ event: event._id });
        if (attendance) {
            return res.status(409).json({
                success: false,
                message: "Attendance has been opened; this event can no longer be unpublished."
            });
        }

        const wasPublished = event.isPublished;
        event.isPublished = false;

        await event.save();

        // Already-unpublished requests were rejected above, so this
        // only records a genuine published -> unpublished transition.
        await AuditLog.create([{
            actorType: "User",
            actor: req.user._id,
            actorLabel: req.user.name,
            action: "EventUnpublished",
            entityType: "Event",
            entity: event._id,
            event: event._id,
            occurredAt: currentTime,
            before: { isPublished: wasPublished },
            after: { isPublished: event.isPublished },
            details: { eventCode: event.code }
        }]);

        return res.status(200).json({
            success: true,
            message: "Event unpublished successfully.",
            event
        });

    } catch (error) {
        console.error("Unpublish event error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to unpublish event."
        });
    }
};

export default unpublishEvent;
