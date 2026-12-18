
import mongoose from "mongoose";

import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const leaveTeam = async (req, res) => {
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
            const team = await EventRegistration.findOne({
                _id: teamId,
                entryType: "Team",
                status: "Draft"
            }).session(session);

            if (!team) {
                throw new Error("Draft team not found.");
            }

            if (team.rosterLocked) {
                throw new Error("The team roster is locked.");
            }

            if (team.captain?.toString() === req.user._id.toString()) {
                throw new Error(
                    "The captain must transfer captaincy before leaving the team."
                );
            }

            const memberIndex = team.members.findIndex(
                member =>
                    member.participant.toString() === req.user._id.toString()
            );

            if (memberIndex === -1) {
                throw new Error("You are not a member of this team.");
            }

            const event = await Event.findById(team.event).session(session);

            if (!event || !event.isPublished) {
                throw new Error("Competition is unavailable.");
            }

            const festival = await Festival.findOne().session(session);

            if (
                !festival ||
                festival.festivalClock < event.openingTime ||
                festival.festivalClock >= event.closingTime
            ) {
                throw new Error("Registration for this competition is closed.");
            }

            const currentTime = festival.festivalClock;

            team.members.splice(memberIndex, 1);

            await team.save({ session });

            await Notification.create(
                [{
                    recipient: team.captain,
                    actor: req.user._id,
                    event: event._id,
                    entry: team._id,
                    eventCode: event.code,
                    teamName: team.teamName,
                    action: "TeamMemberLeft",
                    title: "Team member left",
                    message: `${req.user.name} left your team ${team.teamName}.`,
                    occurredAt: currentTime,
                    notificationKey: `${team._id}:TeamMemberLeft:${req.user._id}`
                }],
                { session }
            );

            responseData = {
                teamId: team._id,
                teamName: team.teamName,
                remainingMembers: team.members.length
            };
        });

        return res.status(200).json({
            success: true,
            message: "You have left the team successfully.",
            team: responseData
        });

    } catch (error) {
        console.error("Leave team error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to leave the team."
        });
    } finally {
        await session.endSession();
    }
};

export default leaveTeam;
