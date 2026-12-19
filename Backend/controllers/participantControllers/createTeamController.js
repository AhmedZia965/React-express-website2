
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import EventRegistration from "../../models/EventRegistration.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Notification from "../../models/Notification.js";

const createTeam = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { eventId, teamName } = req.body;

        if (!mongoose.Types.ObjectId.isValid(eventId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

        if (
            !teamName ||
            typeof teamName !== "string" ||
            teamName.trim().length < 3 ||
            teamName.trim().length > 40
        ) {
            return res.status(400).json({
                success: false,
                message: "Team name must contain 3 to 40 characters."
            });
        }

        let responseData;

        await session.withTransaction(async () => {
            // Lock the festival against simultaneous registration
            // and team membership changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw new Error("Festival has not been configured.");
            }

            // Lock the event against simultaneous team/entry creation.
            const eventLock = await Event.updateOne(
                { _id: eventId },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Competition not found.");
            }

            const event = await Event.findById(eventId).session(session);

            if (!event || !event.isPublished) {
                throw new Error("Competition not found or not published.");
            }

            if (event.isCancelled) {
                throw new Error("This competition has been cancelled and registration is closed.");
            }

            if (event.format !== "Competition") {
                throw new Error("Teams can only be created for competitions.");
            }

            const festival = await Festival.findOne().session(session);

            if (
                !festival ||
                festival.festivalClock < event.openingTime ||
                festival.festivalClock >= event.closingTime
            ) {
                throw new Error("Competition registration is not open.");
            }

            const currentTime = festival.festivalClock;

            // Check whether the participant already has an entry
            // in this competition.
            const existingEntry = await EventRegistration.findOne({
                event: event._id,
                status: { $in: ["Draft", "Waiting", "Confirmed"] },
                $or: [
                    { participant: req.user._id },
                    { "members.participant": req.user._id }
                ]
            }).session(session);

            if (existingEntry) {
                throw new Error(
                    "You already belong to an entry for this competition."
                );
            }

            // Create the team with its captain as the first member.
            const newTeam = new EventRegistration({
                event: event._id,
                entryType: "Team",
                teamName: teamName.trim(),
                originalTeamName: teamName.trim(),
                participant: req.user._id,
                captain: req.user._id,
                originalCaptain: req.user._id,
                members: [
                    {
                        participant: req.user._id,
                        division: req.user.division
                    }
                ],
                originalMembers: [
                    {
                        participant: req.user._id,
                        division: req.user.division
                    }
                ],
                rosterLocked: false,
                status: "Draft",
                // Festival time, not the schema's system-clock
                // defaults; submittedAt is overwritten on submission.
                registrationDate: currentTime,
                submittedAt: currentTime
            });

            await newTeam.save({ session });

            // Find the participant's other pending invitations
            // for this competition before expiring them.
            const pendingInvitations = await TeamInvitation.find({
                recipient: req.user._id,
                event: event._id,
                status: "Pending"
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
                            expiredAt: currentTime
                        }
                    },
                    { session }
                );

                // Notify the participant about every expired invitation.
                const notifications = pendingInvitations.map(invitation => ({
                    recipient: req.user._id,
                    actor: req.user._id,
                    event: event._id,
                    entry: newTeam._id,
                    invitation: invitation._id,
                    eventCode: event.code,
                    teamName: invitation.teamName,
                    action: "InvitationExpired",
                    title: "Team invitation expired",
                    message:
                        `Your invitation to join ${invitation.teamName} ` +
                        `for competition ${event.code} has expired because ` +
                        "you created another team.",
                    occurredAt: currentTime,
                    notificationKey:
                        `${invitation._id}:InvitationExpired:${req.user._id}`
                }));

                await Notification.create(notifications, { session, ordered: true });
            }

            responseData = {
                teamId: newTeam._id,
                eventCode: event.code,
                teamName: newTeam.teamName,
                captain: req.user.name,
                memberCount: newTeam.members.length,
                status: newTeam.status
            };
        });

        return res.status(201).json({
            success: true,
            message: "Team created successfully.",
            team: responseData
        });

    } catch (error) {
        console.error("Create team error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to create team."
        });
    } finally {
        await session.endSession();
    }
};

export default createTeam;
