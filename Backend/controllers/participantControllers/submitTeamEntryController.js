
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import EventRegistration from "../../models/EventRegistration.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";

import settleWaitingLists from "../../utils/settleWaitingLists.js";
import checkParticipantScheduleConflicts from "../../utils/checkParticipantScheduleConflicts.js";
import createInvoiceForConfirmedEntry from "../../utils/createInvoiceForConfirmedEntry.js";
import {
    countConfirmedEntries,
    MAXIMUM_CONFIRMED_ENTRIES
} from "../../utils/confirmedAllowance.js";

const submitTeamEntry = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { teamId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(teamId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid team ID."
            });
        }

        let responseData;

        await session.withTransaction(async () => {

            // Lock the festival against simultaneous allowance changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw new Error("Festival has not been configured.");
            }

            const team = await EventRegistration.findOne({
                _id: teamId,
                entryType: "Team"
            }).session(session);

            if (!team) {
                throw new Error("Draft team not found.");
            }

            if (
                !team.captain ||
                team.captain.toString() !== req.user._id.toString()
            ) {
                throw new Error("Only the team captain can submit this team.");
            }

            // Identical retry after a lost response returns the
            // recorded submission without repeating effects.
            if (["Waiting", "Confirmed"].includes(team.status)) {
                const submittedEvent = await Event.findById(team.event)
                    .select("code")
                    .session(session);
                responseData = {
                    entryId: team._id,
                    eventCode: submittedEvent?.code ?? null,
                    teamName: team.teamName,
                    submissionDivision: team.submissionDivision,
                    status: team.status,
                    memberCount: team.members.length,
                    submittedAt: team.submittedAt,
                    confirmedAt: team.confirmedAt,
                    idempotentReplay: true
                };
                return;
            }

            if (team.status !== "Draft") {
                throw new Error("Draft team not found.");
            }

            // Lock the event document against simultaneous capacity changes.
            const eventLock = await Event.updateOne(
                { _id: team.event },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Event not found.");
            }

            const event = await Event.findById(team.event).session(session);

            if (
                !event ||
                !event.isPublished ||
                event.format !== "Competition"
            ) {
                throw new Error("Competition is unavailable.");
            }

            if (event.isCancelled) {
                throw new Error("This competition has been cancelled and registration is closed.");
            }

            const festival = await Festival.findOne().session(session);

            if (
                !festival ||
                festival.festivalClock < event.openingTime ||
                festival.festivalClock >= event.closingTime
            ) {
                throw new Error("Competition registration is closed.");
            }

            const submissionTime = festival.festivalClock;

            if (team.members.length < 2 || team.members.length > 4) {
                throw new Error(
                    "A team must contain between 2 and 4 accepted members."
                );
            }

            const memberIds = team.members.map(member =>
                member.participant.toString()
            );

            if (new Set(memberIds).size !== memberIds.length) {
                throw new Error("Duplicate team members are not allowed.");
            }

            if (!memberIds.includes(team.captain.toString())) {
                throw new Error("The captain must be an accepted team member.");
            }

            const captainMember = team.members.find(
                member =>
                    member.participant.toString() === team.captain.toString()
            );

            if (!captainMember) {
                throw new Error("Captain division could not be determined.");
            }

            // Prevent any member from appearing in another active entry
            // in this same competition.
            const existingEntry = await EventRegistration.findOne({
                event: event._id,
                _id: { $ne: team._id },
                status: { $in: ["Draft", "Waiting", "Confirmed"] },
                $or: [
                    { participant: { $in: memberIds } },
                    { "members.participant": { $in: memberIds } }
                ]
            }).session(session);

            if (existingEntry) {
                throw new Error(
                    "One or more members already have an active entry in this competition."
                );
            }

            // Give existing eligible waiting entries priority.
            await settleWaitingLists(submissionTime, session);

            const occupiedPlaces = await EventRegistration.countDocuments({
                event: event._id,
                status: "Confirmed"
            }).session(session);

            const hasVacancy = occupiedPlaces < event.capacity;

            // Only confirmed entries consume the five-entry allowance.
            if (hasVacancy) {
                for (const memberId of memberIds) {
                    const confirmedCount =
                        await countConfirmedEntries(memberId, session);

                    if (confirmedCount >= MAXIMUM_CONFIRMED_ENTRIES) {
                        throw new Error(
                            "A team member has reached the maximum of 5 confirmed festival entries."
                        );
                    }
                }

                // Prevent team confirmation if any member has
                // another confirmed session at the same time.
                const scheduleConflicts =
                    await checkParticipantScheduleConflicts(
                        event,
                        memberIds,
                        session
                    );

                if (scheduleConflicts.length > 0) {
                    const conflictingEvents = [
                        ...new Set(
                            scheduleConflicts.map(
                                conflict => conflict.eventCode
                            )
                        )
                    ].join(", ");

                    throw new Error(
                        `The team cannot be confirmed because one or more members have overlapping confirmed sessions: ${conflictingEvents}.`
                    );
                }
            }

            const updatedEvent = await Event.findByIdAndUpdate(
                event._id,
                { $inc: { submissionSequence: 1 } },
                { new: true, session }
            );

            team.submissionSequence = updatedEvent.submissionSequence;
            team.submittedAt = submissionTime;
            team.registrationDate = submissionTime;
            team.submissionDivision = captainMember.division;
            team.rosterLocked = true;

            // Preserve the exact roster submitted by the captain.
            team.originalMembers = team.members.map(member => ({
                participant: member.participant,
                division: member.division
            }));

            team.originalCaptain = team.captain;

            if (hasVacancy) {
                team.status = "Confirmed";
                team.confirmedAt = submissionTime;
            } else {
                team.status = "Waiting";
                team.confirmedAt = null;
            }

            await team.save({ session });

            // Create an invoice only for an immediately confirmed entry.
            if (team.status === "Confirmed") {
                await createInvoiceForConfirmedEntry(
                    team,
                    event,
                    team.confirmedAt,
                    session
                );
            }

            // Team submission outcome by the captain. The entry was a
            // draft above, so a resubmission cannot reach here and
            // duplicate this record. No roster is stored.
            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name,
                    action: team.status === "Confirmed"
                        ? "EntryConfirmed"
                        : "EntryWaitingListed",
                    entityType: "EventRegistration",
                    entity: team._id,
                    event: event._id,
                    occurredAt: submissionTime,
                    before: { status: "Draft" },
                    after: {
                        status: team.status,
                        entryType: team.entryType,
                        teamName: team.teamName ?? null,
                        division: team.submissionDivision,
                        memberCount: team.members.length,
                        submittedAt: team.submittedAt,
                        confirmedAt: team.confirmedAt
                    },
                    details: {
                        eventCode: event.code,
                        submissionSequence: team.submissionSequence
                    }
                }],
                { session }
            );

            // Find pending invitations belonging to this team
            // and other teams in this same competition that were
            // sent to any member of the submitting team.
            const pendingInvitations = await TeamInvitation.find({
                event: event._id,
                status: "Pending",
                $or: [
                    { team: team._id },
                    {
                        team: { $ne: team._id },
                        recipient: { $in: memberIds }
                    }
                ]
            }).session(session);

            if (pendingInvitations.length > 0) {
                const invitationIds = pendingInvitations.map(
                    invitation => invitation._id
                );

                await TeamInvitation.updateMany(
                    {
                        _id: { $in: invitationIds },
                        status: "Pending"
                    },
                    {
                        $set: {
                            status: "Expired",
                            expiredAt: submissionTime
                        }
                    },
                    { session }
                );

                const invitationNotifications = pendingInvitations.map(
                    invitation => ({
                        recipient: invitation.recipient,
                        actor: req.user._id,
                        event: event._id,
                        invitation: invitation._id,
                        eventCode: event.code,
                        teamName: invitation.teamName,
                        action: "InvitationExpired",
                        title: "Team invitation expired",
                        message:
                            `Your pending invitation to join ${invitation.teamName} ` +
                            `for competition ${event.code} has expired because ` +
                            "you or another member joined a submitted team.",
                        occurredAt: submissionTime,
                        notificationKey:
                            `${invitation._id}:InvitationExpired:${invitation.recipient}`
                    })
                );

                await Notification.create(
                    invitationNotifications,
                    { session, ordered: true }
                );
            }

            // Notify all accepted members about their team entry.
            const notifications = team.members.map(member => ({
                recipient: member.participant,
                actor: req.user._id,
                event: event._id,
                entry: team._id,
                eventCode: event.code,
                teamName: team.teamName,
                action: team.status === "Confirmed"
                    ? "EntryConfirmed"
                    : "EntryWaitlisted",
                title: team.status === "Confirmed"
                    ? "Competition entry confirmed"
                    : "Added to waiting list",
                message: team.status === "Confirmed"
                    ? `Your team ${team.teamName} has been confirmed for ${event.title}.`
                    : `Your team ${team.teamName} has been added to the waiting list for ${event.title}.`,
                occurredAt: submissionTime,
                notificationKey: `${team._id}:${team.status}:${member.participant}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, { session, ordered: true });
            }

            responseData = {
                entryId: team._id,
                eventCode: event.code,
                teamName: team.teamName,
                submissionDivision: team.submissionDivision,
                status: team.status,
                memberCount: team.members.length,
                submittedAt: team.submittedAt,
                confirmedAt: team.confirmedAt
            };
        });

        return res.status(200).json({
            success: true,
            message: responseData.idempotentReplay
                ? "Your existing team submission was returned."
                : responseData.status === "Confirmed"
                    ? "Team entry confirmed successfully."
                    : "Team added to the waiting list.",
            idempotentReplay: Boolean(responseData.idempotentReplay),
            entry: responseData
        });

    } catch (error) {
        console.error("Submit team entry error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to submit team entry."
        });
    } finally {
        await session.endSession();
    }
};

export default submitTeamEntry;
