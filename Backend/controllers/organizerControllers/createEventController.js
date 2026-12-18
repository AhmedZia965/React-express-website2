
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";

const getPKTDate = (date) => {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
};

const createEvent = async (req, res) => {
    try {
        const {
            code,
            title,
            description,
            format,
            capacity,
            fee,
            openingTime,
            closingTime
        } = req.body;

        if (
            !code || !title || !description || !format ||
            capacity === undefined || fee === undefined ||
            !openingTime || !closingTime
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide all required event fields."
            });
        }

        const normalizedCode = String(code).trim().toUpperCase();

        if (!/^[A-Z0-9]+$/.test(normalizedCode)) {
            return res.status(400).json({
                success: false,
                message: "Event code must contain only uppercase letters and numbers."
            });
        }

        if (!["Workshop", "Competition"].includes(format)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event format."
            });
        }

        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 24) {
            return res.status(400).json({
                success: false,
                message: "Capacity must be a whole number between 1 and 24."
            });
        }

        if (!Number.isInteger(fee) || fee < 0 || fee > 5000) {
            return res.status(400).json({
                success: false,
                message: "Fee must be a whole number between 0 and 5000."
            });
        }

        const opening = new Date(openingTime);
        const closing = new Date(closingTime);

        if (
            Number.isNaN(opening.getTime()) ||
            Number.isNaN(closing.getTime()) ||
            closing <= opening
        ) {
            return res.status(400).json({
                success: false,
                message: "Closing time must be after opening time."
            });
        }

        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(400).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        // Get festival calendar dates in Pakistan time.
        const festivalStartDay = getPKTDate(festival.startDate);
        const festivalEndDay = getPKTDate(festival.endDate);

        // Build exact festival boundaries in Pakistan time.
        const festivalStart = new Date(
            `${festivalStartDay}T00:00:00+05:00`
        );

        const festivalEndExclusive = new Date(
            `${festivalEndDay}T00:00:00+05:00`
        );

        festivalEndExclusive.setUTCDate(
            festivalEndExclusive.getUTCDate() + 1
        );

        if (
            opening < festivalStart ||
            closing > festivalEndExclusive
        ) {
            return res.status(400).json({
                success: false,
                message: "Event opening and closing times must fall within the festival period."
            });
        }

        const existingEvent = await Event.findOne({
            code: normalizedCode
        });

        if (existingEvent) {
            return res.status(409).json({
                success: false,
                message: "An event with this code already exists."
            });
        }

        const event = await Event.create({
            code: normalizedCode,
            title: title.trim(),
            description: description.trim(),
            format,
            capacity,
            fee,
            openingTime: opening,
            closingTime: closing,
            organizer: req.user._id,
            isPublished: false
        });

        return res.status(201).json({
            success: true,
            message: "Draft event created successfully.",
            event
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "An event with this code already exists."
            });
        }

        console.error("Create event error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create event."
        });
    }
};

export default createEvent;
