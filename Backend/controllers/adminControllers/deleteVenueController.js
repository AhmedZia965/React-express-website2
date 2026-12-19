import mongoose from "mongoose";

import Venue from "../../models/Venue.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import AuditLog from "../../models/AuditLog.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const deleteVenue = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid venue ID."
            });
        }

        let deletedVenue;

        await session.withTransaction(async () => {
            // Same lock the scheduler uses, so a simultaneous
            // reservation cannot slip in while the venue is removed.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { scheduleVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw createError("Festival has not been configured.", 404);
            }

            const venue = await Venue.findById(id).session(session);

            if (!venue) {
                throw createError("Venue not found.", 404);
            }

            const allocatedEvents = await Event.find({ venue: venue._id })
                .select("_id code title")
                .session(session);

            if (allocatedEvents.length > 0) {
                const error = createError(
                    "This venue cannot be deleted because events are allocated to it.",
                    409
                );
                error.affectedEvents = allocatedEvents.map(event => ({
                    eventId: event._id,
                    eventCode: event.code,
                    eventTitle: event.title
                }));
                throw error;
            }

            const beforeVenue = {
                code: venue.code,
                name: venue.name,
                capacity: venue.capacity
            };

            await Venue.deleteOne({ _id: venue._id }, { session });

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            )
                .select("festivalClock")
                .session(session);

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name,
                    action: "VenueDeleted",
                    entityType: "Venue",
                    entity: venue._id,
                    event: null,
                    occurredAt: festival?.festivalClock || new Date(),
                    before: beforeVenue,
                    after: null,
                    details: { venueCode: venue.code }
                }],
                { session }
            );

            deletedVenue = { id: venue._id, code: venue.code, name: venue.name };
        });

        return res.status(200).json({
            success: true,
            message: "Venue deleted successfully.",
            venue: deletedVenue
        });

    } catch (error) {
        console.error("Delete venue error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "Failed to delete venue.",
            ...(error.affectedEvents
                ? { affectedEvents: error.affectedEvents }
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default deleteVenue;