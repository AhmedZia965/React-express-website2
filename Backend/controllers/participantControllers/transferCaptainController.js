
import mongoose from "mongoose";

import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const transferCaptain = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { teamId } = req.params;
        const { newCaptainId } = req.body;

        if (
            !mongoose.Types.ObjectId.isValid(teamId) ||
            !mongoose.Types.ObjectId.isValid(newCaptainId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid team or participant ID."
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

            const existingTeam = await EventRegistration.findOne({
                _id: teamId,
                entryType: "Team",
                status: "Draft"
            }).session(session);

            if (!existingTeam) {
                throw new Error("Draft team not found.");
            }

            // Lock the event before changing team leadership.
            const eventLock = await Event.updateOne(
                { _id: existingTeam.event },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Competition not found.");
            }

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

            if (
                !team.captain ||
                team.captain.toString() !== req.user._id.toString()
            ) {
                throw new Error("Only the current captain can transfer leadership.");
            }

            if (newCaptainId === req.user._id.toString()) {
                throw new Error("You are already the team captain.");
            }

            const newCaptain = team.members.find(
                member =>
                    member.participant.toString() === newCaptainId
            );

            if (!newCaptain) {
                throw new Error(
                    "The new captain must be an accepted team member."
                );
            }

            const event = await Event.findById(team.event).session(session);

            if (!event || !event.isPublished) {
                throw new Error("Competition is unavailable.");
            }

            if (event.isCancelled) {
                throw new Error(
                    "This competition has been cancelled and registration is closed."
                );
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
            const previousCaptainId = team.captain;

            team.captain = newCaptain.participant;
            team.participant = newCaptain.participant;

            await team.save({ session });

            // Notify both the new and previous captains.
            await Notification.create(
                [
                    {
                        recipient: newCaptain.participant,
                        actor: req.user._id,
                        event: event._id,
                        entry: team._id,
                        eventCode: event.code,
                        teamName: team.teamName,
                        action: "CaptainTransferred",
                        title: "You are the new team captain",
                        message: `You are now the captain of ${team.teamName} for ${event.title}.`,
                        occurredAt: currentTime,
                        notificationKey: `${team._id}:CaptainTransferred:${newCaptain.participant}`
                    },
                    {
                        recipient: previousCaptainId,
                        actor: req.user._id,
                        event: event._id,
                        entry: team._id,
                        eventCode: event.code,
                        teamName: team.teamName,
                        action: "CaptainTransferred",
                        title: "Team leadership transferred",
                        message: `You transferred captaincy of ${team.teamName} to another member.`,
                        occurredAt: currentTime,
                        notificationKey: `${team._id}:CaptainTransferred:Previous:${previousCaptainId}`
                    }
                ],
                { session, ordered: true }
            );

            responseData = {
                teamId: team._id,
                teamName: team.teamName,
                previousCaptainId,
                newCaptainId: team.captain
            };
        });

        return res.status(200).json({
            success: true,
            message: "Team captain transferred successfully.",
            team: responseData
        });

    } catch (error) {
        console.error("Transfer captain error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to transfer team captain."
        });
    } finally {
        await session.endSession();
    }
};

export default transferCaptain;
