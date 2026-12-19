
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Attendance from "../../models/Attendance.js";
import AuditLog from "../../models/AuditLog.js";
import {
    buildAttendanceDto,
    evaluateQualification,
    loadAttendanceSettlement,
    settlementForInvoice
} from "../../utils/attendance.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const finalizeEventAttendance = async (req, res) => {
    const session = await mongoose.startSession();

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid event ID."
        });
    }

    const { expectedAttendanceVersion } = req.body || {};
    if (
        expectedAttendanceVersion !== undefined &&
        (!Number.isInteger(expectedAttendanceVersion) ||
            expectedAttendanceVersion < 0)
    ) {
        return res.status(400).json({
            success: false,
            message: "expectedAttendanceVersion must be a non-negative whole number."
        });
    }

    try {
        let responseData;
        let alreadyFinalized = false;

        const buildResponse = (attendance, event, settlementData) => {
            const dto = buildAttendanceDto(attendance, event, settlementData);
            const excludedEntries = dto.entries.filter(
                entry => entry.qualification.status === "Excluded"
            );
            const eligibleEntries = dto.entries.filter(
                entry => entry.qualification.status === "Eligible"
            );
            return {
                attendanceId: attendance._id,
                eventId: event._id,
                eventCode: attendance.eventCode,
                eventTitle: attendance.eventTitle,
                eventFormat: dto.eventFormat,
                finalizedAt: attendance.finalizedAt,
                finalizedBy: attendance.finalizedBy,
                attendanceVersion: attendance.attendanceVersion || 0,
                summary: {
                    totalParticipants: dto.summary.totalParticipants,
                    present: dto.summary.present,
                    absent: dto.summary.absent,
                    pending: dto.summary.pending,
                    totalEntries: dto.summary.totalEntries,
                    eligibleEntries: eligibleEntries.length,
                    excludedEntries: excludedEntries.length
                },
                eligibleEntries: eligibleEntries.map(entry => ({
                    registrationId: entry.registrationId,
                    teamName: entry.teamName
                })),
                excludedEntries: excludedEntries.map(entry => ({
                    registrationId: entry.registrationId,
                    teamName: entry.teamName,
                    reason: entry.exclusionReason
                })),
                entries: dto.entries,
                currentAttendance: dto,
                workshopCompleted: dto.workshopCompleted,
                isFinalized: true
            };
        };

        await session.withTransaction(async () => {

            // Serialize finalization against other festival operations.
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

            if (!festival?.festivalClock) {
                throw createError(
                    "Festival clock is unavailable."
                );
            }

            const currentTime = new Date(festival.festivalClock);

            if (Number.isNaN(currentTime.getTime())) {
                throw createError(
                    "Festival clock is invalid."
                );
            }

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

            const attendance = await Attendance.findOne({
                event: event._id
            }).session(session);

            if (!attendance) {
                throw createError(
                    "Attendance has not been opened for this event.",
                    404
                );
            }

            const settlementData = await loadAttendanceSettlement(
                attendance,
                session
            );

            if (attendance.isFinalized) {
                // Idempotent retry returns the recorded final outcome.
                alreadyFinalized = true;
                responseData = buildResponse(attendance, event, settlementData);
                return;
            }

            if (event.isCancelled) {
                throw createError(
                    "Attendance cannot be finalized for a cancelled event."
                );
            }

            if (
                expectedAttendanceVersion !== undefined &&
                expectedAttendanceVersion !== (attendance.attendanceVersion || 0)
            ) {
                const error = createError(
                    "Attendance was changed by another session. Reload the current attendance before finalizing.",
                    409
                );
                error.currentAttendance = buildAttendanceDto(
                    attendance,
                    event,
                    settlementData
                );
                throw error;
            }

            const allMembers = attendance.entries.flatMap(
                entry => entry.members
            );

            const pendingMembers = allMembers.filter(
                member => member.status === "Pending"
            );

            if (pendingMembers.length > 0) {
                throw createError(
                    `Attendance cannot be finalized. ${pendingMembers.length} participant(s) still need to be marked Present or Absent.`
                );
            }

            // Recheck fully-settled eligibility, reconciling the
            // invoice against verified payments (not status alone).
            const { invoiceById, verifiedByInvoiceId } = settlementData;

            for (const entry of attendance.entries) {
                const invoice = invoiceById.get(
                    entry.invoice.toString()
                );
                if (!invoice) {
                    throw createError(
                        "An attendance entry has a missing invoice."
                    );
                }
                const settlement = settlementForInvoice(
                    invoice,
                    verifiedByInvoiceId.get(entry.invoice.toString()) || 0
                );
                if (
                    !settlement.isFullySettled &&
                    entry.members.some(
                        member => member.status === "Present"
                    )
                ) {
                    throw createError(
                        `Entry ${entry.teamName || entry.registration} has a Present participant but its entry is not fully settled. ${settlement.settlementReason || ""}`.trim()
                    );
                }
            }

            // Calculate competitive eligibility only for competitions.
            if (event.format === "Competition") {

                for (const entry of attendance.entries) {

                    if (entry.entryType === "Individual") {

                        const participantPresent =
                            entry.members.length === 1 &&
                            entry.members[0].status === "Present";

                        entry.eligibilityStatus = participantPresent
                            ? "Eligible"
                            : "Excluded";

                        entry.exclusionReason = participantPresent
                            ? null
                            : "The individual participant was absent.";

                        continue;
                    }

                    if (entry.entryType !== "Team") {
                        throw createError(
                            "An attendance entry has an invalid entry type."
                        );
                    }

                    const submittedRosterSize = entry.submittedRosterSize;

                    if (
                        !Number.isInteger(submittedRosterSize) ||
                        submittedRosterSize < 1 ||
                        entry.members.length !== submittedRosterSize
                    ) {
                        throw createError(
                            "The original submitted team roster is invalid."
                        );
                    }

                    if (!entry.originalCaptain) {
                        throw createError(
                            "A team has no recorded original captain."
                        );
                    }

                    const captain = entry.members.find(
                        member =>
                            member.participant.toString() ===
                            entry.originalCaptain.toString()
                    );

                    if (!captain) {
                        throw createError(
                            "The original captain is missing from the attendance roster."
                        );
                    }

                    const presentCount = entry.members.filter(
                        member => member.status === "Present"
                    ).length;

                    const requiredPresentCount = Math.ceil(
                        submittedRosterSize * 0.75
                    );

                    const captainPresent =
                        captain.status === "Present";

                    const enoughMembersPresent =
                        presentCount >= requiredPresentCount;

                    if (captainPresent && enoughMembersPresent) {
                        entry.eligibilityStatus = "Eligible";
                        entry.exclusionReason = null;
                    } else {
                        entry.eligibilityStatus = "Excluded";

                        const reasons = [];

                        if (!captainPresent) {
                            reasons.push(
                                "The original captain was absent."
                            );
                        }

                        if (!enoughMembersPresent) {
                            reasons.push(
                                `Only ${presentCount} of ${submittedRosterSize} original team members were present; at least ${requiredPresentCount} were required.`
                            );
                        }

                        entry.exclusionReason = reasons.join(" ");
                    }
                }
            } else {
                // Workshops record attendance without competitive scoring.
                for (const entry of attendance.entries) {
                    entry.eligibilityStatus = "Pending";
                    entry.exclusionReason = null;
                }
            }

            for (const entry of attendance.entries) {
                const qualification = evaluateQualification(
                    entry,
                    event.format,
                    true
                );
                entry.presentCount = qualification.presentCount;
                entry.requiredPresentCount =
                    qualification.requiredPresentCount;
                entry.captainPresent = qualification.captainPresent;
                if (event.format === "Competition") {
                    entry.eligibilityStatus = qualification.status;
                    entry.exclusionReason = qualification.exclusionReason;
                }
            }

            const beforeSummary = {
                isFinalized: false,
                attendanceVersion: attendance.attendanceVersion || 0,
                pending: pendingMembers.length
            };

            attendance.isFinalized = true;
            attendance.finalizedBy = req.user._id;
            attendance.finalizedAt = currentTime;
            attendance.attendanceVersion =
                (attendance.attendanceVersion || 0) + 1;
            if (!attendance.eventFormat) {
                attendance.eventFormat = event.format;
            }

            await attendance.save({ session });

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name || req.user.email || null,
                    action: "AttendanceFinalized",
                    entityType: "Attendance",
                    entity: attendance._id,
                    event: event._id,
                    occurredAt: currentTime,
                    before: beforeSummary,
                    after: {
                        isFinalized: true,
                        attendanceVersion: attendance.attendanceVersion,
                        finalizedAt: attendance.finalizedAt,
                        entries: attendance.entries.map(entry => ({
                            registrationId: entry.registration,
                            eligibilityStatus: entry.eligibilityStatus,
                            exclusionReason: entry.exclusionReason,
                            presentCount: entry.presentCount,
                            requiredPresentCount:
                                entry.requiredPresentCount,
                            captainPresent: entry.captainPresent
                        }))
                    }
                }],
                { session, ordered: true }
            );

            responseData = buildResponse(attendance, event, settlementData);
        });

        return res.status(200).json({
            success: true,
            message: alreadyFinalized
                ? "Attendance has already been finalized."
                : "Event attendance finalized successfully. It can no longer be changed.",
            alreadyFinalized,
            attendance: responseData
        });

    } catch (error) {
        console.error("Finalize event attendance error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to finalize event attendance.",
            ...(error.currentAttendance
                ? { currentAttendance: error.currentAttendance }
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default finalizeEventAttendance;
