import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";

const getPKTDate = (date) => {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
};

const updateEvent = async (req, res) => {
    try {
        const { id } = req.params;

        const event = await Event.findOne({
            _id: id,
            organizer: req.user._id
        });

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found or you do not own this event."
            });
        }

        if (event.isCancelled) {
            return res.status(409).json({
                success: false,
                code: "EVENT_CANCELLED",
                message: "A cancelled event cannot be edited or reopened."
            });
        }

        if (req.body.code !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Event code cannot be changed."
            });
        }

        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(400).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const allowedFields = [
            "title",
            "description",
            "format",
            "capacity",
            "fee",
            "openingTime",
            "closingTime"
        ];

        const isOpen = festival.festivalClock >= event.openingTime;

        const submittedFields = Object.keys(req.body);

        for (const field of submittedFields) {
            if (!allowedFields.includes(field)) {
                return res.status(400).json({
                    success: false,
                    message: `Field '${field}' cannot be updated.`
                });
            }

            if (isOpen && !["title", "description"].includes(field)) {
                return res.status(400).json({
                    success: false,
                    message: "Only title and description can be edited after an event opens."
                });
            }
        }

        for (const field of submittedFields) {
            if (["title", "description"].includes(field)) {
                if (
                    typeof req.body[field] !== "string" ||
                    !req.body[field].trim()
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `${field} cannot be empty.`
                    });
                }

                event[field] = req.body[field].trim();
            } else if (field === "format") {
                if (!["Workshop", "Competition"].includes(req.body.format)) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid event format."
                    });
                }

                event.format = req.body.format;
            } else if (field === "capacity") {
                if (
                    !Number.isInteger(req.body.capacity) ||
                    req.body.capacity < 1 ||
                    req.body.capacity > 24
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Capacity must be a whole number between 1 and 24."
                    });
                }

                event.capacity = req.body.capacity;
            } else if (field === "fee") {
                if (
                    !Number.isInteger(req.body.fee) ||
                    req.body.fee < 0 ||
                    req.body.fee > 5000
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Fee must be a whole number between 0 and 5000."
                    });
                }

                event.fee = req.body.fee;
            } else if (field === "openingTime" || field === "closingTime") {
                const date = new Date(req.body[field]);

                if (Number.isNaN(date.getTime())) {
                    return res.status(400).json({
                        success: false,
                        message: `Invalid ${field}.`
                    });
                }

                event[field] = date;
            }
        }

        if (event.closingTime <= event.openingTime) {
            return res.status(400).json({
                success: false,
                message: "Closing time must be after opening time."
            });
        }

        // Validate event times against festival boundaries in PKT.
        const festivalStartDay = getPKTDate(festival.startDate);
        const festivalEndDay = getPKTDate(festival.endDate);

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
            event.openingTime < festivalStart ||
            event.closingTime > festivalEndExclusive
        ) {
            return res.status(400).json({
                success: false,
                message: "Event opening and closing times must fall within the festival period."
            });
        }

        // A scheduled event must keep fitting its allocated venue.
        if (event.isScheduled && event.venue) {
            if (event.isModified("format")) {
                return res.status(400).json({
                    success: false,
                    message: "Format cannot be changed after an event has been scheduled."
                });
            }

            if (event.isModified("capacity")) {
                const venue = await Venue.findById(event.venue);

                const requiredSeats = event.format === "Competition"
                    ? event.capacity * 4
                    : event.capacity;

                if (!venue || venue.capacity < requiredSeats) {
                    return res.status(400).json({
                        success: false,
                        message: `This event would require ${requiredSeats} seats, but its venue${venue ? ` ${venue.code} has only ${venue.capacity}` : " was not found"}.`
                    });
                }
            }
        }

        await event.save();

        return res.status(200).json({
            success: true,
            message: "Event updated successfully.",
            event
        });

    } catch (error) {
        console.error("Update event error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update event."
        });
    }
};

export default updateEvent;