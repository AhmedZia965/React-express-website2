
import Event from "../../models/Event.js";

const getAllEvents = async (req, res) => {
    try {
        const events = await Event.find()
            .populate("organizer", "name email")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: events.length,
            events
        });

    } catch (error) {
        console.error("Get all events error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve festival events."
        });
    }
};

export default getAllEvents;
