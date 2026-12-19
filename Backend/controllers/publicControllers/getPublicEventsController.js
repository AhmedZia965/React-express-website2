
import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import Festival from "../../models/Festival.js";

const getPublicEvents = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival settings not found."
            });
        }

        const currentTime = festival.festivalClock;

        const events = await Event.find({ isPublished: true })
            .select(
                "code title format fee capacity openingTime closingTime festivalDay venue sessionStart sessionEnd isScheduled"
            )
            .populate("venue", "code name capacity");

        const formattedEvents = await Promise.all(
            events.map(async (event) => {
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

                return {
                    _id: event._id,
                    code: event.code,
                    title: event.title,
                    format: event.format,
                    fee: event.fee,
                    capacity: event.capacity,
                    occupied,
                    vacancies: Math.max(0, event.capacity - occupied),
                    queueSize,
                    openingTime: event.openingTime,
                    closingTime: event.closingTime,
                    state,
                    festivalDay: event.festivalDay,
                    venue: event.venue,
                    sessionStart: event.sessionStart,
                    sessionEnd: event.sessionEnd,
                    isScheduled: event.isScheduled,
                    scheduleStatus: event.isScheduled ? "Scheduled" : "Unscheduled",
                    myStatus: myRegistration?.status || null
                };
            })
        );

        return res.status(200).json({
            success: true,
            count: formattedEvents.length,
            events: formattedEvents
        });

    } catch (error) {
        console.error("Get public events error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve public events."
        });
    }
};

export default getPublicEvents;
