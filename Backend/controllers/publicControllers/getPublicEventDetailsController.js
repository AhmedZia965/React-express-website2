
import mongoose from "mongoose";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";

const getPublicEventDetails = async (req, res) => {
    try {
        const { id } = req.params;

        // Validate event ID
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

        // Find only published events and include organizer name
        const event = await Event.findOne({
            _id: id,
            isPublished: true
        }).populate("organizer", "name");

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found."
            });
        }

        // Get festival clock
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const currentTime = festival.festivalClock;

        // Calculate event state using festival clock
        let state;

        if (currentTime < event.openingTime) {
            state = "Upcoming";
        } else if (currentTime < event.closingTime) {
            state = "Open";
        } else {
            state = "Closed";
        }

        return res.status(200).json({
            success: true,
            event: {
                id: event._id,
                code: event.code,
                title: event.title,
                description: event.description,
                format: event.format,
                capacity: event.capacity,
                fee: event.fee,
                openingTime: event.openingTime,
                closingTime: event.closingTime,
                state,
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
