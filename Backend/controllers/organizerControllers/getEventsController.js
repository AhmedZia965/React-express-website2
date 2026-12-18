
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";

const getOrganizerEvents = async (req, res) => {
    try {
        const events = await Event.find({
            organizer: req.user._id
        })
            .populate("organizer", "name email")
            .sort({ createdAt: -1 });

        const festival = await Festival.findOne();

        return res.status(200).json({
            success: true,
            count: events.length,
            festivalClock: festival?.festivalClock || null,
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
