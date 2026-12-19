
import mongoose from "mongoose";

import Venue from "../../models/Venue.js";
import Festival from "../../models/Festival.js";
import Event from "../../models/Event.js";
import AuditLog from "../../models/AuditLog.js";

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const updateVenue = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { code, name, capacity } = req.body;

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid venue ID."
            });
        }

        if (
            code === undefined &&
            name === undefined &&
            capacity === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one venue field must be provided."
            });
        }

        // Validate venue code if provided.
        let updatedCode;

        if (code !== undefined) {
            if (
                typeof code !== "string" ||
                !/^[A-Za-z0-9]+$/.test(code.trim())
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Venue code must contain only letters and numbers."
                });
            }

            updatedCode = code.trim().toUpperCase();
        }

        // Validate venue name if provided.
        let updatedName;

        if (name !== undefined) {
            if (
                typeof name !== "string" ||
                !name.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "A valid venue name is required."
                });
            }

            updatedName = name.trim();
        }

        // Validate venue capacity if provided.
        if (
            capacity !== undefined &&
            (
                !Number.isInteger(capacity) ||
                capacity < 1
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Venue capacity must be a positive whole number."
            });
        }

        let responseVenue;

        await session.withTransaction(async () => {

            // Coordinate venue changes with event scheduling.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                {
                    $inc: { scheduleVersion: 1 }
                },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw createError(
                    "Festival has not been configured.",
                    404
                );
            }

            const venue = await Venue.findById(
                req.params.id
            ).session(session);

            if (!venue) {
                throw createError(
                    "Venue not found.",
                    404
                );
            }

            const beforeVenue = {
                code: venue.code,
                name: venue.name,
                capacity: venue.capacity
            };

            // Check whether the updated code is already in use.
            if (updatedCode !== undefined) {
                const existingVenue = await Venue.findOne({
                    code: updatedCode,
                    _id: { $ne: venue._id }
                }).session(session);

                if (existingVenue) {
                    throw createError(
                        "A venue with this code already exists.",
                        409
                    );
                }

                venue.code = updatedCode;
            }

            if (updatedName !== undefined) {
                venue.name = updatedName;
            }

            // A capacity change must preserve every existing allocation,
            // whether it is a reduction or an increase that still falls
            // short of what an allocation requires.
            if (capacity !== undefined) {
                const allocatedEvents = await Event.find({
                    venue: venue._id,
                    isScheduled: true,
                    isCancelled: { $ne: true }
                })
                    .select("_id code title format capacity festivalDay sessionStart sessionEnd")
                    .session(session);

                const affectedEvents = allocatedEvents
                    .filter(event => {
                        const requiredSeats =
                            event.format === "Competition"
                                ? event.capacity * 4
                                : event.capacity;

                        return requiredSeats > capacity;
                    })
                    .map(event => ({
                        eventId: event._id,
                        eventCode: event.code,
                        eventTitle: event.title,
                        format: event.format,
                        advertisedCapacity: event.capacity,
                        festivalDay: event.festivalDay,
                        sessionStart: event.sessionStart,
                        sessionEnd: event.sessionEnd,
                        requiredSeats:
                            event.format === "Competition"
                                ? event.capacity * 4
                                : event.capacity
                    }));

                if (affectedEvents.length > 0) {
                    const error = createError(
                        "Capacity cannot be set below the seats required by existing event allocations.",
                        409
                    );

                    error.affectedEvents = affectedEvents;

                    throw error;
                }
            }

            if (capacity !== undefined) {
                venue.capacity = capacity;
            }

            await venue.save({ session });

            const afterVenue = {
                code: venue.code,
                name: venue.name,
                capacity: venue.capacity
            };

            // An identical resubmission changes nothing and is not
            // audited, so retries never duplicate the record.
            if (
                beforeVenue.code !== afterVenue.code ||
                beforeVenue.name !== afterVenue.name ||
                beforeVenue.capacity !== afterVenue.capacity
            ) {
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
                        action: "VenueUpdated",
                        entityType: "Venue",
                        entity: venue._id,
                        event: null,
                        // The festival lock above guarantees the
                        // festival (and its clock) exists.
                        occurredAt: festival.festivalClock,
                        before: beforeVenue,
                        after: afterVenue,
                        details: { venueCode: venue.code }
                    }],
                    { session }
                );
            }

            responseVenue = {
                id: venue._id,
                code: venue.code,
                name: venue.name,
                capacity: venue.capacity,
                updatedAt: venue.updatedAt
            };
        });

        return res.status(200).json({
            success: true,
            message: "Venue updated successfully.",
            venue: responseVenue
        });

    } catch (error) {
        console.error("Update venue error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : error.code === 11000
                    ? "A venue with this code already exists."
                    : "Failed to update venue.",
            ...(error.affectedEvents
                ? { affectedEvents: error.affectedEvents }
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default updateVenue;
