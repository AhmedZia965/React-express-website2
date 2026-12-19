
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Attendance from "../../models/Attendance.js";
import Invoice from "../../models/Invoice.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const updateEventAttendance = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { updates } = req.body;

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

            const attendance = await Attendance.findOne({
                event: event._id
            }).session(session);

            if (!attendance) {
                throw createError(
                    "Attendance has not been opened for this event.",
                    404
                );
            }

            if (attendance.isFinalized) {
                throw createError(
                    "Finalized attendance cannot be changed.",
                    409
                );
            }

            const invoiceIds = attendance.entries.map(
                entry => entry.invoice
            );

            const invoices = await Invoice.find({
                _id: { $in: invoiceIds }
            }).session(session);

            const invoiceById = new Map(
                invoices.map(invoice => [
                    invoice._id.toString(),
                    invoice
                ])
            );

            for (const update of updates) {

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

                if (update.status === "Present") {
                    const invoice = invoiceById.get(
                        entry.invoice.toString()
                    );

                    if (
                        !invoice ||
                        invoice.status !== "Paid" ||
                        invoice.balanceDue !== 0
                    ) {
                        throw createError(
                            `${member.name} cannot be marked Present because the entry invoice is not fully paid.`
                        );
                    }
                }

                member.status = update.status;
                member.markedAt = currentTime;
                member.markedBy = req.user._id;
            }

            await attendance.save({ session });

            const allMembers = attendance.entries.flatMap(
                entry => entry.members
            );

            responseData = {
                attendanceId: attendance._id,
                updatedCount: updates.length,
                summary: {
                    totalParticipants: allMembers.length,
                    present: allMembers.filter(
                        member => member.status === "Present"
                    ).length,
                    absent: allMembers.filter(
                        member => member.status === "Absent"
                    ).length,
                    pending: allMembers.filter(
                        member => member.status === "Pending"
                    ).length
                },
                isFinalized: attendance.isFinalized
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
                : "Failed to update event attendance."
        });

    } finally {
        await session.endSession();
    }
};

export default updateEventAttendance;
