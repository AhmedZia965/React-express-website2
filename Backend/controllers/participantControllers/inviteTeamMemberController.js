
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import User from "../../models/User.js";
import EventRegistration from "../../models/EventRegistration.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Notification from "../../models/Notification.js";

const inviteTeamMember = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { teamId } = req.params;
        const { email } = req.body;

        if (!mongoose.Types.ObjectId.isValid(teamId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid team ID."
            });
        }

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: "Participant email is required."
            });
        }

        let createdInvitation;

        await session.withTransaction(async () => {
            // Lock the festival against simultaneous registration
            // and team membership changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                const error = new Error(
                    "Festival has not been configured."
                );
                error.statusCode = 404;
                throw error;
            }

            const team = await EventRegistration.findById(teamId)
                .session(session);

            if (!team || team.entryType !== "Team") {
                const error = new Error("Team not found.");
                error.statusCode = 404;
                throw error;
            }

            if (String(team.captain) !== String(req.user._id)) {
                const error = new Error(
                    "Only the team captain can invite members."
                );
                error.statusCode = 403;
                throw error;
            }

            if (team.status !== "Draft" || team.rosterLocked) {
                const error = new Error(
                    "Invitations are only allowed while the team is being formed."
                );
                error.statusCode = 400;
                throw error;
            }

            if (team.members.length >= 4) {
                const error = new Error(
                    "A team cannot contain more than four members."
                );
                error.statusCode = 400;
                throw error;
            }

            const event = await Event.findById(team.event).session(session);

            if (!event || !event.isPublished || event.format !== "Competition") {
                const error = new Error("Competition not found.");
                error.statusCode = 404;
                throw error;
            }

            if (event.isCancelled) {
                const error = new Error(
                    "This competition has been cancelled and registration is closed."
                );
                error.statusCode = 400;
                throw error;
            }

            // Lock the event to serialize team invitation requests.
            const eventLock = await Event.updateOne(
                { _id: event._id },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                const error = new Error("Event not found.");
                error.statusCode = 404;
                throw error;
            }

            const festival = await Festival.findOne().session(session);

            if (!festival) {
                const error = new Error(
                    "Festival has not been configured."
                );
                error.statusCode = 404;
                throw error;
            }

            const currentTime = festival.festivalClock;

            if (
                currentTime < event.openingTime ||
                currentTime >= event.closingTime
            ) {
                const error = new Error(
                    "Invitations are only allowed while registration is open."
                );
                error.statusCode = 400;
                throw error;
            }

            const recipient = await User.findOne({
                email: email.trim().toLowerCase(),
                role: "Participant"
            }).session(session);

            if (!recipient) {
                const error = new Error(
                    "No registered participant was found with this email."
                );
                error.statusCode = 404;
                throw error;
            }

            if (String(recipient._id) === String(req.user._id)) {
                const error = new Error(
                    "You cannot invite yourself."
                );
                error.statusCode = 400;
                throw error;
            }

            const alreadyMember = team.members.some(
                member =>
                    String(member.participant) === String(recipient._id)
            );

            if (alreadyMember) {
                const error = new Error(
                    "This participant is already a team member."
                );
                error.statusCode = 400;
                throw error;
            }

            const existingEntry = await EventRegistration.findOne({
                event: event._id,
                status: {
                    $in: ["Draft", "Waiting", "Confirmed"]
                },
                $or: [
                    { participant: recipient._id },
                    { "members.participant": recipient._id }
                ]
            }).session(session);

            if (existingEntry) {
                const error = new Error(
                    "This participant already belongs to an active entry or team in this competition."
                );
                error.statusCode = 409;
                throw error;
            }

            const existingInvitation = await TeamInvitation.findOne({
                team: team._id,
                recipient: recipient._id,
                status: "Pending"
            }).session(session);

            if (existingInvitation) {
                const error = new Error(
                    "This participant already has a pending invitation."
                );
                error.statusCode = 409;
                throw error;
            }

            const invitation = new TeamInvitation({
                event: event._id,
                team: team._id,
                eventCode: event.code,
                teamName: team.teamName,
                sender: req.user._id,
                recipient: recipient._id,
                recipientEmail: recipient.email,
                sentAt: currentTime,
                status: "Pending"
            });

            const savedInvitations = await TeamInvitation.create(
                [invitation],
                { session }
            );

            createdInvitation = savedInvitations[0];

            await Notification.create(
                [
                    {
                        recipient: recipient._id,
                        actor: req.user._id,
                        event: event._id,
                        invitation: invitation._id,
                        eventCode: event.code,
                        teamName: team.teamName,
                        action: "InvitationReceived",
                        title: "New team invitation",
                        message:
                            `You have been invited to join "${team.teamName}" ` +
                            `for competition ${event.code}.`,
                        occurredAt: currentTime,
                        notificationKey:
                            `${invitation._id}:InvitationReceived:${recipient._id}`
                    }
                ],
                { session }
            );
        });

        return res.status(201).json({
            success: true,
            message: "Team invitation sent successfully.",
            invitation: createdInvitation
        });

    } catch (error) {
        console.error("Invite team member error:", error);

        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A pending invitation already exists."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to send team invitation."
        });

    } finally {
        await session.endSession();
    }
};

export default inviteTeamMember;
