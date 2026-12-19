
import Venue from "../../models/Venue.js";
import Festival from "../../models/Festival.js";
import AuditLog from "../../models/AuditLog.js";

const createVenue = async (req, res) => {
    try {
        const { code, name, capacity } = req.body;

        if (!code || !name || capacity === undefined) {
            return res.status(400).json({
                success: false,
                message: "Please provide venue code, name and capacity."
            });
        }

        if (
            typeof code !== "string" ||
            !/^[A-Za-z0-9]+$/.test(code.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "Venue code must contain only letters and numbers."
            });
        }

        if (
            typeof name !== "string" ||
            !name.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid venue name."
            });
        }

        if (
            !Number.isInteger(capacity) ||
            capacity < 1
        ) {
            return res.status(400).json({
                success: false,
                message: "Venue capacity must be a positive whole number."
            });
        }

        const normalizedCode = code.trim().toUpperCase();

        // Audit time is always the festival clock, so the festival
        // must be configured before a venue can be created; there is
        // no system-clock fallback. Checked before any mutation.
        const festival = await Festival.findOne()
            .select("festivalClock")
            .lean();

        if (!festival?.festivalClock) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const existingVenue = await Venue.findOne({
            code: normalizedCode
        });

        if (existingVenue) {
            // Identical retry after a lost response returns the
            // recorded venue instead of creating a duplicate/audit.
            if (
                existingVenue.name === name.trim() &&
                existingVenue.capacity === capacity
            ) {
                return res.status(200).json({
                    success: true,
                    message: "Venue already exists with these details.",
                    idempotentReplay: true,
                    venue: existingVenue
                });
            }
            return res.status(409).json({
                success: false,
                code: "VENUE_CODE_TAKEN",
                message: "A venue with this code already exists."
            });
        }

        const venue = await Venue.create({
            code: normalizedCode,
            name: name.trim(),
            capacity
        });

        await AuditLog.create([{
            actorType: "User",
            actor: req.user._id,
            actorLabel: req.user.name,
            action: "VenueCreated",
            entityType: "Venue",
            entity: venue._id,
            event: null,
            occurredAt: festival.festivalClock,
            before: null,
            after: {
                code: venue.code,
                name: venue.name,
                capacity: venue.capacity
            },
            details: { venueCode: venue.code }
        }]);

        return res.status(201).json({
            success: true,
            message: "Venue created successfully.",
            venue
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A venue with this code already exists."
            });
        }

        console.error("Create venue error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create venue."
        });
    }
};

export default createVenue;
