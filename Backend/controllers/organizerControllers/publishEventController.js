
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import AuditLog from "../../models/AuditLog.js";

const getPKTDate = (date) => {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
};

const publishEvent = async (req, res) => {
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
                message: "A cancelled event cannot be published."
            });
        }

        if (event.isPublished) {
            return res.status(200).json({
                success: true,
                message: "Event is already published.",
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

        if (event.openingTime <= currentTime) {
            return res.status(400).json({
                success: false,
                message: "An event cannot be published after its opening time."
            });
        }

        // Validate event dates against festival boundaries in PKT.
        const festivalStartDay = getPKTDate(festival.startDate);
        const festivalEndDay = getPKTDate(festival.endDate);

        const festivalStart = new Date(
            `${festivalStartDay}T00:00:00+05:00`
        );

        const festivalEndExclusive = new Date(
            `${festivalEndDay}T00:00:00+05:00`
        );

        festivalEndExclusive.setUTCDate(
            festivalEndExclusive.getUTCDate() + 1
        );

        if (
            event.openingTime < festivalStart ||
            event.closingTime > festivalEndExclusive ||
            event.closingTime <= event.openingTime
        ) {
            return res.status(400).json({
                success: false,
                message: "Event dates must fall within the festival period."
            });
        }

        const wasPublished = event.isPublished;
        event.isPublished = true;

        await event.save();

        // Already-published requests were rejected above, so this only
        // records a genuine unpublished -> published transition.
        await AuditLog.create([{
            actorType: "User",
            actor: req.user._id,
            actorLabel: req.user.name,
            action: "EventPublished",
            entityType: "Event",
            entity: event._id,
            event: event._id,
            occurredAt: currentTime,
            before: { isPublished: wasPublished },
            after: { isPublished: event.isPublished },
            details: { eventCode: event.code }
        }]);

        // Festival dates are fixed once events are published against them.
        if (!festival.datesLocked) {
            festival.datesLocked = true;
            await festival.save();
        }

        return res.status(200).json({
            success: true,
            message: "Event published successfully.",
            event
        });

    } catch (error) {
        console.error("Publish event error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to publish event."
        });
    }
};

export default publishEvent;
