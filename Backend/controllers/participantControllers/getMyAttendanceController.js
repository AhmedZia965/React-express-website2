import mongoose from "mongoose";

import Attendance from "../../models/Attendance.js";
import Event from "../../models/Event.js";
import { buildParticipantAttendanceOutcome } from "../../utils/attendance.js";

// Own attendance outcomes only: an outcome is included only when the
// caller is on that entry's frozen roster, and it contains no other
// entry's roster or any member emails.
export const loadMyAttendanceOutcomes = async (participantId) => {
    const attendances = await Attendance.find({
        "entries.members.participant": participantId
    }).sort({ openedAt: -1 });

    if (attendances.length === 0) {
        return { outcomes: [], byRegistrationId: new Map() };
    }

    const events = await Event.find({
        _id: { $in: attendances.map((attendance) => attendance.event) }
    }).select("code title format isCancelled");
    const eventById = new Map(
        events.map((event) => [event._id.toString(), event])
    );

    const outcomes = [];
    const byRegistrationId = new Map();

    for (const attendance of attendances) {
        const event = eventById.get(attendance.event.toString());
        for (const entry of attendance.entries) {
            const outcome = buildParticipantAttendanceOutcome(
                attendance,
                event,
                entry,
                participantId
            );
            if (outcome) {
                outcomes.push(outcome);
                byRegistrationId.set(entry.registration.toString(), outcome);
            }
        }
    }

    return { outcomes, byRegistrationId };
};

const getMyAttendance = async (req, res) => {
    try {
        const { outcomes } = await loadMyAttendanceOutcomes(req.user._id);
        const { registrationId } = req.params;

        if (registrationId) {
            if (!mongoose.Types.ObjectId.isValid(registrationId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid registration ID."
                });
            }
            const outcome = outcomes.find(
                (item) =>
                    item.registrationId.toString() === registrationId
            );
            if (!outcome) {
                return res.status(404).json({
                    success: false,
                    message:
                        "Attendance outcome not found for this registration."
                });
            }
            return res.status(200).json({
                success: true,
                attendance: outcome
            });
        }

        return res.status(200).json({
            success: true,
            count: outcomes.length,
            attendance: outcomes
        });
    } catch (error) {
        console.error("Get my attendance error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your attendance."
        });
    }
};

export default getMyAttendance;
