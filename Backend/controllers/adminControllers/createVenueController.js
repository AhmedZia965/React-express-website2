
import Venue from "../../models/Venue.js";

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

        const existingVenue = await Venue.findOne({
            code: normalizedCode
        });

        if (existingVenue) {
            return res.status(409).json({
                success: false,
                message: "A venue with this code already exists."
            });
        }

        const venue = await Venue.create({
            code: normalizedCode,
            name: name.trim(),
            capacity
        });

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
