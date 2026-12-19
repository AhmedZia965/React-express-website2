
import mongoose from "mongoose";
import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import Festival from "../../models/Festival.js";

const getPublicEventDetails = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID."
            });
        }

        const event = await Event.findOne({
            _id: id,
            isPublished: true
        })
            .populate("organizer", "name")
            .populate("venue", "code name capacity");

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found."
            });
        }

        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival settings not found."
            });
        }

        const currentTime = festival.festivalClock;

        let state;

        if (currentTime < event.openingTime) {
            state = "Upcoming";
        } else if (currentTime < event.closingTime) {
            state = "Open";
        } else {
            state = "Closed";
        }

        const [occupied, queueSize, myRegistration] = await Promise.all([
            EventRegistration.countDocuments({
                event: event._id,
                status: "Confirmed"
            }),

            EventRegistration.countDocuments({
                event: event._id,
                status: "Waiting"
            }),

            req.user
                ? EventRegistration.findOne({
                    event: event._id,
                    status: { $in: ["Confirmed", "Waiting"] },
                    $or: [
                        { participant: req.user._id },
                        { captain: req.user._id },
                        { members: { $elemMatch: { participant: req.user._id } } },
                        { originalCaptain: req.user._id },
                        { originalMembers: { $elemMatch: { participant: req.user._id } } }
                    ]
                }).select("status")
                : null
        ]);

        return res.status(200).json({
            success: true,
            event: {
                id: event._id,
                code: event.code,
                title: event.title,
                description: event.description,
                format: event.format,
                capacity: event.capacity,
                occupied,
                vacancies: Math.max(0, event.capacity - occupied),
                queueSize,
                fee: event.fee,
                openingTime: event.openingTime,
                closingTime: event.closingTime,
                state,
                festivalDay: event.festivalDay,
                venue: event.venue,
                sessionStart: event.sessionStart,
                sessionEnd: event.sessionEnd,
                isScheduled: event.isScheduled,
                scheduleStatus: event.isScheduled ? "Scheduled" : "Unscheduled",
                myStatus: myRegistration?.status || null,
                organizer: event.organizer?.name || "Unknown"
            }
        });

    } catch (error) {
        console.error("Get public event details error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve event details."
        });
    }
};

export default getPublicEventDetails;
