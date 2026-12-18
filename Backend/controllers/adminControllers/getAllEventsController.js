
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";

const getAllEvents = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const clock = festival.festivalClock;

        const events = await Event.find()
            .populate("organizer", "name email")
            .sort({ createdAt: -1 });

        const eventsWithStatus = events.map(event => {
            let status = "Upcoming";

            if (clock >= event.closingTime) {
                status = "Closed";
            } else if (clock >= event.openingTime) {
                status = "Open";
            }

            return {
                ...event.toObject(),
                status
            };
        });

        return res.status(200).json({
            success: true,
            count: eventsWithStatus.length,
            festivalClock: clock,
            events: eventsWithStatus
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
