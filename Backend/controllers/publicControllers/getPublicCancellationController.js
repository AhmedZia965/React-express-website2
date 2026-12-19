import mongoose from "mongoose";
import Event from "../../models/Event.js";
import EventCancellation from "../../models/EventCancellation.js";

// Preserved public cancellation record for a published event. Exposes only
// public fields: no rosters, judges or affected-entry identities.
const getPublicCancellation = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

        const event = await Event.findOne({ _id: id, isPublished: true })
            .select("code title format isCancelled cancelledAt");
        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found."
            });
        }
        if (!event.isCancelled) {
            return res.status(404).json({
                success: false,
                message: "This event has not been cancelled."
            });
        }

        const record = await EventCancellation.findOne({ event: event._id })
            .select("eventCode eventTitle format reason cancelledAt scheduleSnapshot");
        const snap = record?.scheduleSnapshot || {};

        return res.status(200).json({
            success: true,
            cancellation: {
                eventId: event._id,
                eventCode: record?.eventCode || event.code,
                eventTitle: record?.eventTitle || event.title,
                format: record?.format || event.format,
                reason: record?.reason || null,
                cancelledAt: record?.cancelledAt || event.cancelledAt || null,
                previousSchedule: {
                    festivalDay: snap.festivalDay ? Number(snap.festivalDay) : null,
                    venueCode: snap.venueCode || null,
                    venueName: snap.venueName || null,
                    sessionStart: snap.sessionStart || null,
                    sessionEnd: snap.sessionEnd || null
                }
            }
        });
    } catch (error) {
        console.error("Get public cancellation error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve cancellation record."
        });
    }
};

export default getPublicCancellation;
