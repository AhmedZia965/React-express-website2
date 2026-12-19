import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Attendance from "../../models/Attendance.js";
import {
    attendanceOpenEligibility,
    buildAttendanceDto,
    loadAttendanceSettlement
} from "../../utils/attendance.js";

const getEventAttendance = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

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

        const attendance = await Attendance.findOne({
            event: event._id
        })
            .populate("entries.members.markedBy", "name email")
            .populate("openedBy", "name email")
            .populate("finalizedBy", "name email");

        if (!attendance) {
            const festival = await Festival.findOne().select("festivalClock");
            const eligibility = attendanceOpenEligibility(
                event,
                festival?.festivalClock
            );
            return res.status(404).json({
                success: false,
                message: "Attendance has not been opened for this event.",
                attendance: null,
                attendanceStatus: "NotOpened",
                canOpen: eligibility.canOpen,
                canOpenReason: eligibility.reason,
                event: {
                    id: event._id,
                    eventId: event._id,
                    code: event.code,
                    title: event.title,
                    format: event.format,
                    isPublished: event.isPublished,
                    isCancelled: event.isCancelled,
                    isScheduled: event.isScheduled,
                    festivalDay: event.festivalDay,
                    venue: event.venue,
                    sessionStart: event.sessionStart,
                    sessionEnd: event.sessionEnd,
                    closingTime: event.closingTime
                }
            });
        }

        const settlement = await loadAttendanceSettlement(attendance);
        const dto = buildAttendanceDto(attendance, event, settlement);

        return res.status(200).json({
            success: true,
            attendanceStatus: attendance.isFinalized ? "Finalized" : "Open",
            canOpen: false,
            canOpenReason: "Attendance has already been opened for this event.",
            attendance: dto
        });
    } catch (error) {
        console.error("Get event attendance error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve event attendance."
        });
    }
};

export default getEventAttendance;
