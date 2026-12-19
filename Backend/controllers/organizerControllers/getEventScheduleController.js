
import Event from "../../models/Event.js";

const getEventSchedule = async (req, res) => {
    try {
        const event = await Event.findOne({
            _id: req.params.id,
            organizer: req.user._id
        })
            .populate("venue", "code name capacity")
            .populate("assignedJudges", "name email");

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found or you do not own this event."
            });
        }

        return res.status(200).json({
            success: true,
            schedule: {
                eventId: event._id,
                eventCode: event.code,
                eventTitle: event.title,
                format: event.format,
                isScheduled: event.isScheduled,
                festivalDay: event.festivalDay,
                venue: event.venue,
                sessionStart: event.sessionStart,
                sessionEnd: event.sessionEnd,
                assignedJudges: event.assignedJudges,
                scheduleVersion: event.scheduleVersion
            }
        });

    } catch (error) {
        console.error("Get event schedule error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve event schedule."
        });
    }
};

export default getEventSchedule;
