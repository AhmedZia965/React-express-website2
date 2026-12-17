
import Event from "../../models/Event.js";

const getOrganizerEvents = async (req, res) => {
    try {
        const events = await Event.find({
            $or: [
                { isPublished: true },
                {
                    organizer: req.user._id,
                    isPublished: false
                }
            ]
        })
            .populate("organizer", "name email")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: events.length,
            events
        });

    } catch (error) {
        console.error("Get organizer events error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve events."
        });
    }
};

export default getOrganizerEvents;
