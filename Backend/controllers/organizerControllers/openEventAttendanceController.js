
import mongoose from "mongoose";
import User from "../../models/User.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";
import EventRegistration from "../../models/EventRegistration.js";
import Invoice from "../../models/Invoice.js";
import Attendance from "../../models/Attendance.js";
import AuditLog from "../../models/AuditLog.js";
import {
    attendanceOpenEligibility,
    buildAttendanceDto,
    loadAttendanceSettlement
} from "../../utils/attendance.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const openEventAttendance = async (req, res) => {
    const session = await mongoose.startSession();

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid event ID."
        });
    }

    try {
        let responseData;
        let alreadyOpened = false;

        await session.withTransaction(async () => {

            // Lock festival operations against concurrent changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw createError(
                    "Festival has not been configured.",
                    404
                );
            }

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            ).session(session);

            if (!festival || !festival.festivalClock) {
                throw createError(
                    "Festival clock is unavailable.",
                    400
                );
            }

            const currentTime = new Date(festival.festivalClock);

            if (Number.isNaN(currentTime.getTime())) {
                throw createError(
                    "Festival clock is invalid.",
                    400
                );
            }

            // Find an event owned by the logged-in organizer.
            const event = await Event.findOne({
                _id: req.params.id,
                organizer: req.user._id
            }).session(session);

            if (!event) {
                throw createError(
                    "Event not found or you do not own this event.",
                    404
                );
            }

            // Idempotent retry: opening an already-open attendance
            // returns the recorded record without repeating effects.
            const existingAttendance = await Attendance.findOne({
                event: event._id
            }).session(session);

            if (existingAttendance) {
                alreadyOpened = true;
                const settlement = await loadAttendanceSettlement(
                    existingAttendance,
                    session
                );
                responseData = buildAttendanceDto(
                    existingAttendance,
                    event,
                    settlement
                );
                responseData.totalEntries = responseData.summary.totalEntries;
                responseData.totalParticipants =
                    responseData.summary.totalParticipants;
                return;
            }

            const eligibility = attendanceOpenEligibility(
                event,
                currentTime
            );
            if (!eligibility.canOpen) {
                throw createError(eligibility.reason);
            }

            const venue = await Venue.findById(
                event.venue
            ).session(session);

            if (!venue) {
                throw createError(
                    "The event's allocated venue could not be found.",
                    404
                );
            }

            // Get all confirmed registrations.
            const registrations = await EventRegistration.find({
                event: event._id,
                status: "Confirmed"
            })
                .sort({ confirmedAt: 1, createdAt: 1 })
                .session(session);

            const registrationIds = registrations.map(
                registration => registration._id
            );

            // Retrieve the invoices belonging to confirmed entries.
            const invoices = await Invoice.find({
                entry: { $in: registrationIds }
            }).session(session);

            const invoiceByEntry = new Map(
                invoices.map(invoice => [
                    invoice.entry.toString(),
                    invoice
                ])
            );

            const attendanceEntries = [];

            for (const registration of registrations) {

                const invoice = invoiceByEntry.get(
                    registration._id.toString()
                );

                if (!invoice) {
                    throw createError(
                        `Invoice is missing for a confirmed entry in event ${event.code}.`
                    );
                }

                let participantIds = [];
                let originalCaptain = null;

                if (registration.entryType === "Individual") {
                    participantIds = [registration.participant];
                } else if (registration.entryType === "Team") {

                    if (
                        !Array.isArray(registration.originalMembers) ||
                        registration.originalMembers.length === 0
                    ) {
                        throw createError(
                            "A confirmed team has no original submitted roster."
                        );
                    }

                    if (!registration.originalCaptain) {
                        throw createError(
                            "A confirmed team has no recorded original captain."
                        );
                    }

                    participantIds = registration.originalMembers.map(
                        member => member.participant
                    );

                    originalCaptain = registration.originalCaptain;

                    const captainIncluded = participantIds.some(
                        participantId =>
                            participantId.toString() ===
                            originalCaptain.toString()
                    );

                    if (!captainIncluded) {
                        throw createError(
                            "The original captain is missing from the submitted team roster."
                        );
                    }
                } else {
                    throw createError(
                        "The registration has an invalid entry type."
                    );
                }

                // Remove duplicate participant IDs.
                participantIds = [
                    ...new Map(
                        participantIds
                            .filter(Boolean)
                            .map(id => [id.toString(), id])
                    ).values()
                ];

                if (participantIds.length === 0) {
                    throw createError(
                        "A confirmed entry has no valid participants."
                    );
                }

                const submittedRosterSize = participantIds.length;

                if (
                    registration.entryType === "Team" &&
                    submittedRosterSize !== registration.originalMembers.length
                ) {
                    throw createError(
                        "The original submitted roster contains duplicate or invalid members."
                    );
                }

                const users = await User.find({
                    _id: { $in: participantIds }
                })
                    .select("_id name email")
                    .session(session);

                if (users.length !== participantIds.length) {
                    throw createError(
                        "One or more participants could not be found."
                    );
                }

                const usersById = new Map(
                    users.map(user => [
                        user._id.toString(),
                        user
                    ])
                );

                const members = participantIds.map(participantId => {
                    const user = usersById.get(
                        participantId.toString()
                    );

                    return {
                        participant: user._id,
                        name: user.name,
                        email: user.email,
                        status: "Pending"
                    };
                });

                attendanceEntries.push({
                    registration: registration._id,
                    invoice: invoice._id,
                    entryType: registration.entryType,
                    teamName: registration.entryType === "Team"
                        ? registration.originalTeamName || registration.teamName
                        : null,
                    originalCaptain,
                    submittedRosterSize,
                    members,
                    eligibilityStatus: "Pending",
                    exclusionReason: null
                });
            }

            const [attendance] = await Attendance.create(
                [{
                    event: event._id,
                    eventCode: event.code,
                    eventTitle: event.title,
                    eventFormat: event.format,
                    attendanceVersion: 0,
                    openedBy: req.user._id,
                    openedAt: currentTime,

                    scheduleSnapshot: {
                        festivalDay: event.festivalDay,
                        venue: venue._id,
                        venueCode: venue.code,
                        venueName: venue.name,
                        sessionStart: event.sessionStart,
                        sessionEnd: event.sessionEnd,
                        scheduleVersion: event.scheduleVersion,
                        assignedJudges: event.assignedJudges || []
                    },

                    entries: attendanceEntries
                }],
                { session }
            );

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name || req.user.email || null,
                    action: "AttendanceOpened",
                    entityType: "Attendance",
                    entity: attendance._id,
                    event: event._id,
                    occurredAt: currentTime,
                    before: null,
                    after: {
                        eventCode: event.code,
                        eventFormat: event.format,
                        schedule: attendance.scheduleSnapshot,
                        totalEntries: attendance.entries.length,
                        totalParticipants: attendance.entries.reduce(
                            (total, entry) => total + entry.members.length,
                            0
                        ),
                        isFinalized: false
                    }
                }],
                { session, ordered: true }
            );

            const settlement = await loadAttendanceSettlement(
                attendance,
                session
            );
            responseData = buildAttendanceDto(attendance, event, settlement);
            responseData.totalEntries = responseData.summary.totalEntries;
            responseData.totalParticipants =
                responseData.summary.totalParticipants;
        });

        return res.status(alreadyOpened ? 200 : 201).json({
            success: true,
            message: alreadyOpened
                ? "Attendance has already been opened for this event."
                : "Event attendance opened successfully.",
            alreadyOpened,
            attendance: responseData
        });

    } catch (error) {
        console.error("Open event attendance error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to open event attendance."
        });

    } finally {
        await session.endSession();
    }
};

export default openEventAttendance;
