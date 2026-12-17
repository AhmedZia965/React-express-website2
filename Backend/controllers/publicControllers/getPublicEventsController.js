
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";

const getPublicEvents = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const currentTime = festival.festivalClock;

        const events = await Event.find({
            isPublished: true
        }).select(
            "code title format fee openingTime closingTime"
        );

        const formattedEvents = events.map((event) => {
            let state;

            if (currentTime < event.openingTime) {
                state = "Upcoming";
            } else if (currentTime < event.closingTime) {
                state = "Open";
            } else {
                state = "Closed";
            }

            return {
                _id: event._id,
                code: event.code,
                title: event.title,
                format: event.format,
                fee: event.fee,
                openingTime: event.openingTime,
                closingTime: event.closingTime,
                state
            };
        });

        return res.status(200).json({
            success: true,
            count: formattedEvents.length,
            events: formattedEvents
        });

    } catch (error) {
        console.error("Get public events error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve events."
        });
    }
};

export default getPublicEvents;
