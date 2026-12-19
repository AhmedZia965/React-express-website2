import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Attendance from "../../models/Attendance.js";
import { requiredVenueSeatsFor } from "./scheduleEventController.js";

const getEventSchedule = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "A valid event ID is required."
            });
        }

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

        const attendance = await Attendance.findOne({ event: event._id })
            .select("isFinalized openedAt finalizedAt");

        const attendanceOpened = Boolean(attendance);
        const canSchedule = !event.isCancelled && !attendanceOpened;

        return res.status(200).json({
            success: true,
            schedule: {
                eventId: event._id,
                eventCode: event.code,
                eventTitle: event.title,
                format: event.format,
                capacity: event.capacity,
                capacityUnit: event.format === "Competition"
                    ? "team places"
                    : "participant places",
                requiredVenueSeats: requiredVenueSeatsFor(event),
                isPublished: event.isPublished,
                isCancelled: event.isCancelled,
                isScheduled: event.isScheduled,
                festivalDay: event.festivalDay,
                venue: event.venue,
                sessionStart: event.sessionStart,
                sessionEnd: event.sessionEnd,
                assignedJudges: event.assignedJudges,
                scheduleVersion: event.scheduleVersion,
                attendanceOpened,
                attendanceFinalized: Boolean(attendance?.isFinalized),
                canSchedule,
                cannotScheduleReason: event.isCancelled
                    ? "A cancelled event cannot be scheduled."
                    : attendanceOpened
                        ? "Attendance has been opened; the schedule is fixed."
                        : null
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
