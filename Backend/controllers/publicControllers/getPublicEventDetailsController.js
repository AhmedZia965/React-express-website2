import mongoose from "mongoose";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import {
    formatPublicEvent,
    loadPublicEventCounts,
    loadCancellations
} from "../../utils/publicProgramme.js";

const getPublicEventDetails = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

        const event = await Event.findOne({ _id: id, isPublished: true })
            .populate("organizer", "name")
            .populate("venue", "code name capacity");
        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found."
            });
        }

        const festival = await Festival.findOne();
        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival settings not found."
            });
        }

        const [counts, cancellations] = await Promise.all([
            loadPublicEventCounts([event], req.user?._id || null),
            loadCancellations([event])
        ]);

        const formatted = formatPublicEvent(event, {
            currentTime: festival.festivalClock,
            ...counts.get(String(event._id)),
            cancellation: cancellations.get(String(event._id)) || null,
            includeDescription: true
        });

        return res.status(200).json({
            success: true,
            event: {
                ...formatted,
                organizer: event.organizer?.name || "Unknown"
            }
        });
    } catch (error) {
        console.error("Get public event details error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve event details."
        });
    }
};

export default getPublicEventDetails;
