
import mongoose from "mongoose";

import TeamInvitation from "../../models/TeamInvitation.js";
import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const revokeInvitation = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { invitationId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(invitationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid invitation ID."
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

            const invitation = await TeamInvitation.findOne({
                _id: invitationId,
                status: "Pending"
            }).session(session);

            if (!invitation) {
                throw new Error("Pending invitation not found.");
            }

            const team = await EventRegistration.findById(
                invitation.team
            ).session(session);

            if (!team || team.status !== "Draft" || team.rosterLocked) {
                throw new Error("This team can no longer manage invitations.");
            }

            if (
                !team.captain ||
                team.captain.toString() !== req.user._id.toString()
            ) {
                throw new Error(
                    "Only the team captain can revoke invitations."
                );
            }

            const event = await Event.findById(
                invitation.event
            ).session(session);

            if (
                !event ||
                !event.isPublished ||
                event.format !== "Competition"
            ) {
                throw new Error("Competition not found or unavailable.");
            }

            if (event.isCancelled) {
                throw new Error(
                    "This competition has been cancelled and registration is closed."
                );
            }

            // Lock the event to serialize invitation operations.
            const eventLock = await Event.updateOne(
                { _id: event._id },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Competition not found.");
            }

            const festival = await Festival.findOne().session(session);

            if (!festival) {
                throw new Error("Festival has not been configured.");
            }

            const currentTime = festival.festivalClock;

            if (
                currentTime < event.openingTime ||
                currentTime >= event.closingTime
            ) {
                throw new Error(
                    "Invitations can only be revoked while registration is open."
                );
            }

            invitation.status = "Revoked";
            invitation.revokedAt = currentTime;

            await invitation.save({ session });

            await Notification.create(
                [{
                    recipient: invitation.recipient,
                    actor: req.user._id,
                    event: invitation.event,
                    entry: team._id,
                    invitation: invitation._id,
                    eventCode: invitation.eventCode,
                    teamName: invitation.teamName,
                    action: "InvitationRevoked",
                    title: "Team invitation revoked",
                    message: `Your invitation to join ${invitation.teamName} has been revoked.`,
                    occurredAt: currentTime,
                    notificationKey: `${invitation._id}:InvitationRevoked:${invitation.recipient}`
                }],
                { session }
            );

            responseData = {
                invitationId: invitation._id,
                status: invitation.status,
                teamName: invitation.teamName
            };
        });

        return res.status(200).json({
            success: true,
            message: "Invitation revoked successfully.",
            invitation: responseData
        });

    } catch (error) {
        console.error("Revoke invitation error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to revoke invitation."
        });
    } finally {
        await session.endSession();
    }
};

export default revokeInvitation;
