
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

const finalizeEventAttendance = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        let responseData;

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

            if (event.isCancelled) {
                throw createError(
                    "Attendance cannot be finalized for a cancelled event."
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
                    "Attendance has already been finalized.",
                    409
                );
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

            // Recheck payment eligibility before finalization.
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

            for (const entry of attendance.entries) {
                const invoice = invoiceById.get(
                    entry.invoice.toString()
                );

                if (!invoice) {
                    throw createError(
                        "An attendance entry has a missing invoice."
                    );
                }

                const isFullyPaid =
                    invoice.status === "Paid" &&
                    invoice.balanceDue === 0;

                if (
                    !isFullyPaid &&
                    entry.members.some(
                        member => member.status === "Present"
                    )
                ) {
                    throw createError(
                        `Entry ${entry.teamName || entry.registration} has a Present participant but its invoice is not fully paid.`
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

            attendance.isFinalized = true;
            attendance.finalizedBy = req.user._id;
            attendance.finalizedAt = currentTime;

            await attendance.save({ session });

            const eligibleEntries = event.format === "Competition"
                ? attendance.entries.filter(
                    entry => entry.eligibilityStatus === "Eligible"
                )
                : [];

            const excludedEntries = event.format === "Competition"
                ? attendance.entries.filter(
                    entry => entry.eligibilityStatus === "Excluded"
                )
                : [];

            responseData = {
                attendanceId: attendance._id,
                eventId: event._id,
                eventCode: attendance.eventCode,
                eventTitle: attendance.eventTitle,
                eventFormat: event.format,
                finalizedAt: attendance.finalizedAt,
                finalizedBy: attendance.finalizedBy,
                summary: {
                    totalParticipants: allMembers.length,
                    present: allMembers.filter(
                        member => member.status === "Present"
                    ).length,
                    absent: allMembers.filter(
                        member => member.status === "Absent"
                    ).length,
                    totalEntries: attendance.entries.length,
                    eligibleEntries: eligibleEntries.length,
                    excludedEntries: excludedEntries.length
                },
                excludedEntries: excludedEntries.map(entry => ({
                    registrationId: entry.registration,
                    teamName: entry.teamName,
                    reason: entry.exclusionReason
                })),
                isFinalized: true
            };
        });

        return res.status(200).json({
            success: true,
            message: "Event attendance finalized successfully. It can no longer be changed.",
            attendance: responseData
        });

    } catch (error) {
        console.error("Finalize event attendance error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to finalize event attendance."
        });

    } finally {
        await session.endSession();
    }
};

export default finalizeEventAttendance;
