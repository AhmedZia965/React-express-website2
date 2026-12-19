
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Attendance from "../../models/Attendance.js";
import { attendanceOpenEligibility } from "../../utils/attendance.js";

const getOrganizerEvents = async (req, res) => {
    try {
        const events = await Event.find({
            organizer: req.user._id
        })
            .populate("organizer", "name email")
            .sort({ createdAt: -1 });

        const festival = await Festival.findOne();

        const attendances = await Attendance.find({
            event: { $in: events.map((event) => event._id) }
        }).select("event isFinalized openedAt finalizedAt attendanceVersion");
        const attendanceByEventId = new Map(
            attendances.map((attendance) => [
                attendance.event.toString(),
                attendance
            ])
        );

        const enrichedEvents = events.map((event) => {
            const attendance = attendanceByEventId.get(
                event._id.toString()
            );
            const eligibility = attendance
                ? {
                      canOpen: false,
                      reason:
                          "Attendance has already been opened for this event."
                  }
                : attendanceOpenEligibility(
                      event,
                      festival?.festivalClock
                  );
            return {
                ...event.toObject(),
                // Legacy events predate the field; editors need a
                // concrete version to send back as expectedEventVersion.
                eventVersion: event.eventVersion || 0,
                attendanceOpened: Boolean(attendance),
                attendanceFinalized: Boolean(attendance?.isFinalized),
                attendanceStatus: attendance
                    ? attendance.isFinalized
                        ? "Finalized"
                        : "Open"
                    : "NotOpened",
                attendanceVersion: attendance?.attendanceVersion || 0,
                canOpenAttendance: eligibility.canOpen,
                canOpenAttendanceReason: eligibility.reason
            };
        });

        return res.status(200).json({
            success: true,
            count: enrichedEvents.length,
            festivalClock: festival?.festivalClock || null,
            events: enrichedEvents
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
