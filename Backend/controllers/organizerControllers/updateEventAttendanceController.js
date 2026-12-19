
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Attendance from "../../models/Attendance.js";
import AuditLog from "../../models/AuditLog.js";
import {
    buildAttendanceDto,
    loadAttendanceSettlement,
    settlementForInvoice
} from "../../utils/attendance.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const updateEventAttendance = async (req, res) => {
    const session = await mongoose.startSession();

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid event ID."
        });
    }

    try {
        const { updates, expectedAttendanceVersion } = req.body;

        if (
            (!Number.isInteger(expectedAttendanceVersion) ||
                expectedAttendanceVersion < 0)
        ) {
            return res.status(400).json({
                success: false,
                message: "expectedAttendanceVersion must be a non-negative whole number."
            });
        }

        if (
            !Array.isArray(updates) ||
            updates.length === 0
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one attendance update is required."
            });
        }

        if (
            !updates.every(update =>
                update &&
                typeof update.registrationId === "string" &&
                mongoose.Types.ObjectId.isValid(update.registrationId) &&
                typeof update.participantId === "string" &&
                mongoose.Types.ObjectId.isValid(update.participantId) &&
                ["Present", "Absent"].includes(update.status)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Every update must contain a valid registration ID, participant ID, and Present or Absent status."
            });
        }

        // Prevent duplicate updates for the same participant.
        const updateKeys = updates.map(update =>
            `${update.registrationId}:${update.participantId}`
        );

        if (new Set(updateKeys).size !== updateKeys.length) {
            return res.status(400).json({
                success: false,
                message: "Duplicate participant updates are not allowed."
            });
        }

        let responseData;

        await session.withTransaction(async () => {

            // Serialize attendance changes with other festival operations.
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

            if (event.isCancelled) {
                throw createError(
                    "This event has been cancelled and its attendance cannot be changed.",
                    409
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
            const { invoiceById, verifiedByInvoiceId } = settlementData;

            const resolveUpdate = (update) => {
                const entry = attendance.entries.find(
                    item =>
                        item.registration.toString() ===
                        update.registrationId
                );
                if (!entry) {
                    throw createError(
                        "One or more registrations are not part of this attendance record."
                    );
                }
                const member = entry.members.find(
                    item =>
                        item.participant.toString() ===
                        update.participantId
                );
                if (!member) {
                    throw createError(
                        "One or more participants are not part of the frozen attendance roster."
                    );
                }
                return { entry, member };
            };

            const resolved = updates.map(update => ({
                update,
                ...resolveUpdate(update)
            }));
            const changed = resolved.filter(
                ({ update, member }) => member.status !== update.status
            );

            if (attendance.isFinalized) {
                if (changed.length > 0) {
                    const error = createError(
                        "Finalized attendance cannot be changed.",
                        409
                    );
                    error.currentAttendance = buildAttendanceDto(
                        attendance,
                        event,
                        settlementData
                    );
                    throw error;
                }
                // Identical retry after finalization is a safe no-op.
                const dto = buildAttendanceDto(attendance, event, settlementData);
                responseData = {
                    attendanceId: attendance._id,
                    updatedCount: updates.length,
                    changedCount: 0,
                    unchanged: true,
                    attendanceVersion: attendance.attendanceVersion || 0,
                    summary: {
                        totalParticipants: dto.summary.totalParticipants,
                        present: dto.summary.present,
                        absent: dto.summary.absent,
                        pending: dto.summary.pending
                    },
                    isFinalized: true,
                    currentAttendance: dto
                };
                return;
            }

            // An identical resubmission is a replay, not a conflict,
            // even when it carries the previous version.
            if (
                changed.length > 0 &&
                expectedAttendanceVersion !== (attendance.attendanceVersion || 0)
            ) {
                const error = createError(
                    "Attendance was changed by another session. Reload the current attendance before saving.",
                    409
                );
                error.currentAttendance = buildAttendanceDto(
                    attendance,
                    event,
                    settlementData
                );
                throw error;
            }

            const beforeDecisions = changed.map(({ update, member }) => ({
                registrationId: update.registrationId,
                participantId: update.participantId,
                status: member.status
            }));

            for (const { update, entry, member } of changed) {
                if (update.status === "Present") {
                    const invoice = invoiceById.get(
                        entry.invoice.toString()
                    );
                    const settlement = settlementForInvoice(
                        invoice,
                        verifiedByInvoiceId.get(entry.invoice.toString()) || 0
                    );
                    if (!settlement.isFullySettled) {
                        throw createError(
                            `${member.name} cannot be marked Present because the entry is not fully settled. ${settlement.settlementReason || ""}`.trim()
                        );
                    }
                }
                member.status = update.status;
                member.markedAt = currentTime;
                member.markedBy = req.user._id;
            }

            if (changed.length > 0) {
                attendance.attendanceVersion =
                    (attendance.attendanceVersion || 0) + 1;
                await attendance.save({ session });

                await AuditLog.create(
                    [{
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: req.user.name || req.user.email || null,
                        action: "AttendanceUpdated",
                        entityType: "Attendance",
                        entity: attendance._id,
                        event: event._id,
                        occurredAt: currentTime,
                        before: { decisions: beforeDecisions },
                        after: {
                            decisions: changed.map(({ update }) => ({
                                registrationId: update.registrationId,
                                participantId: update.participantId,
                                status: update.status
                            })),
                            attendanceVersion: attendance.attendanceVersion
                        }
                    }],
                    { session, ordered: true }
                );
            }

            const dto = buildAttendanceDto(attendance, event, settlementData);
            responseData = {
                attendanceId: attendance._id,
                updatedCount: updates.length,
                changedCount: changed.length,
                unchanged: changed.length === 0,
                attendanceVersion: attendance.attendanceVersion || 0,
                summary: {
                    totalParticipants: dto.summary.totalParticipants,
                    present: dto.summary.present,
                    absent: dto.summary.absent,
                    pending: dto.summary.pending
                },
                isFinalized: attendance.isFinalized,
                currentAttendance: dto
            };
        });

        return res.status(200).json({
            success: true,
            message: "Attendance updated successfully.",
            attendance: responseData
        });

    } catch (error) {
        console.error("Update event attendance error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to update event attendance.",
            ...(error.currentAttendance
                ? { currentAttendance: error.currentAttendance }
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default updateEventAttendance;
