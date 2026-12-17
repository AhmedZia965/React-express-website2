
import Event from "../../models/Event.js";

const publishEvent = async (req, res) => {
    try {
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

        if (event.isPublished) {
            return res.status(400).json({
                success: false,
                message: "Event is already published."
            });
        }

        const now = new Date();

        if (event.openingTime <= now) {
            return res.status(400).json({
                success: false,
                message: "An event cannot be published after its opening time."
            });
        }

        event.isPublished = true;

        await event.save();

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
