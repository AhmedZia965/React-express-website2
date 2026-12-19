import mongoose from "mongoose";

import Venue from "../../models/Venue.js";
import User from "../../models/User.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import { requiredVenueSeatsFor } from "./scheduleEventController.js";

const getSchedulingOptions = async (req, res) => {
    try {
        const [venueDocs, judges, festival] = await Promise.all([
            Venue.find().select("code name capacity").sort({ code: 1 }),
            User.find({ role: "Judge" }).select("name email").sort({ name: 1 }),
            Festival.findOne().select("name startDate endDate festivalClock")
        ]);

        // Optional ?eventId= adds the seats this event requires and
        // whether each venue can hold it. Without it the response is
        // exactly as before (venues + judges), plus festival info.
        let eventSummary = null;
        let requiredVenueSeats = null;

        if (req.query.eventId) {
            if (!mongoose.Types.ObjectId.isValid(req.query.eventId)) {
                return res.status(400).json({
                    success: false,
                    message: "A valid event ID is required."
                });
            }

            const event = await Event.findOne({
                _id: req.query.eventId,
                organizer: req.user._id
            }).select("code title format capacity isScheduled isCancelled scheduleVersion");

            if (!event) {
                return res.status(404).json({
                    success: false,
                    message: "Event not found or you do not own this event."
                });
            }

            requiredVenueSeats = requiredVenueSeatsFor(event);
            eventSummary = {
                eventId: event._id,
                eventCode: event.code,
                eventTitle: event.title,
                format: event.format,
                capacity: event.capacity,
                capacityUnit: event.format === "Competition"
                    ? "team places"
                    : "participant places",
                requiredVenueSeats,
                isScheduled: event.isScheduled,
                isCancelled: event.isCancelled,
                scheduleVersion: event.scheduleVersion
            };
        }

        const venues = venueDocs.map((venue) => {
            const plain = venue.toObject();
            if (requiredVenueSeats !== null) {
                plain.requiredVenueSeats = requiredVenueSeats;
                plain.meetsCapacity = venue.capacity >= requiredVenueSeats;
                plain.headroomSeats = venue.capacity - requiredVenueSeats;
            }
            return plain;
        });

        return res.status(200).json({
            success: true,
            venues,
            judges,
            ...(eventSummary ? { event: eventSummary } : {}),
            festival: festival
                ? {
                    name: festival.name,
                    startDate: festival.startDate,
                    endDate: festival.endDate,
                    festivalClock: festival.festivalClock
                }
                : null
        });

    } catch (error) {
        console.error("Get Scheduling Options Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve scheduling options."
        });
    }
};

export default getSchedulingOptions;
