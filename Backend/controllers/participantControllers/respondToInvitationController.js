
import mongoose from "mongoose";

import TeamInvitation from "../../models/TeamInvitation.js";
import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const respondToInvitation = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { invitationId } = req.params;
        const { action } = req.body;

        if (!mongoose.Types.ObjectId.isValid(invitationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid invitation ID."
            });
        }

        if (!["Accept", "Decline"].includes(action)) {
            return res.status(400).json({
                success: false,
                message: "Action must be Accept or Decline."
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
                recipient: req.user._id,
                status: "Pending"
            }).session(session);

            if (!invitation) {
                throw new Error("Pending invitation not found.");
            }

            const team = await EventRegistration.findById(
                invitation.team
            ).session(session);

            if (!team || team.status !== "Draft" || team.rosterLocked) {
                throw new Error("This team is no longer accepting members.");
            }

            const event = await Event.findById(
                invitation.event
            ).session(session);

            if (!event || !event.isPublished) {
                throw new Error("This event is unavailable.");
            }

            if (event.isCancelled) {
                throw new Error(
                    "This event has been cancelled and registration is closed."
                );
            }

            // Lock the event to serialize invitation responses.
            const eventLock = await Event.updateOne(
                { _id: event._id },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Event not found.");
            }

            const festival = await Festival.findOne().session(session);

            if (
                !festival ||
                festival.festivalClock < event.openingTime ||
                festival.festivalClock >= event.closingTime
            ) {
                throw new Error("Registration for this event is closed.");
            }

            const currentTime = festival.festivalClock;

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
                    "You already belong to an entry for this event."
                );
            }

            if (action === "Accept") {
                // Only accepted members count toward the team limit.
                if (team.members.length >= 4) {
                    throw new Error(
                        "The team has reached its maximum of four members."
                    );
                }

                team.members.push({
                    participant: req.user._id,
                    division: req.user.division
                });

                await team.save({ session });

                // Find other pending invitations received by this
                // participant for the same competition.
                const otherInvitations = await TeamInvitation.find({
                    recipient: req.user._id,
                    event: event._id,
                    status: "Pending",
                    _id: { $ne: invitation._id }
                }).session(session);

                if (otherInvitations.length > 0) {
                    const otherInvitationIds = otherInvitations.map(
                        item => item._id
                    );

                    await TeamInvitation.updateMany(
                        {
                            _id: { $in: otherInvitationIds },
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

                    // Notify the participant about each expired invitation.
                    const expiredNotifications = otherInvitations.map(
                        item => ({
                            recipient: req.user._id,
                            actor: req.user._id,
                            event: event._id,
                            invitation: item._id,
                            eventCode: event.code,
                            teamName: item.teamName,
                            action: "InvitationExpired",
                            title: "Team invitation expired",
                            message:
                                `Your invitation to join ${item.teamName} ` +
                                `for competition ${event.code} has expired ` +
                                "because you joined another team.",
                            occurredAt: currentTime,
                            notificationKey:
                                `${item._id}:InvitationExpired:${req.user._id}`
                        })
                    );

                    await Notification.create(
                        expiredNotifications,
                        { session, ordered: true }
                    );
                }

                invitation.status = "Accepted";
                invitation.respondedAt = currentTime;

                await invitation.save({ session });

                await Notification.create(
                    [{
                        recipient: invitation.sender,
                        actor: req.user._id,
                        event: event._id,
                        entry: team._id,
                        invitation: invitation._id,
                        eventCode: event.code,
                        teamName: team.teamName,
                        action: "InvitationAccepted",
                        title: "Team invitation accepted",
                        message: `${req.user.name} accepted your invitation to join ${team.teamName}.`,
                        occurredAt: currentTime,
                        notificationKey: `${invitation._id}:InvitationAccepted:${invitation.sender}`
                    }],
                    { session }
                );
            } else {
                invitation.status = "Declined";
                invitation.respondedAt = currentTime;

                await invitation.save({ session });

                await Notification.create(
                    [{
                        recipient: invitation.sender,
                        actor: req.user._id,
                        event: event._id,
                        entry: team._id,
                        invitation: invitation._id,
                        eventCode: event.code,
                        teamName: team.teamName,
                        action: "InvitationDeclined",
                        title: "Team invitation declined",
                        message: `${req.user.name} declined your invitation to join ${team.teamName}.`,
                        occurredAt: currentTime,
                        notificationKey: `${invitation._id}:InvitationDeclined:${invitation.sender}`
                    }],
                    { session }
                );
            }

            responseData = {
                invitationId: invitation._id,
                status: invitation.status,
                teamName: team.teamName
            };
        });

        return res.status(200).json({
            success: true,
            message: action === "Accept"
                ? "Invitation accepted successfully."
                : "Invitation declined successfully.",
            invitation: responseData
        });

    } catch (error) {
        console.error("Respond to invitation error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to respond to invitation."
        });
    } finally {
        await session.endSession();
    }
};

export default respondToInvitation;
