
import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";

const getEventEntries = async (req, res) => {
    try {
        const { id: eventId } = req.params;

        const event = await Event.findOne({
            _id: eventId,
            organizer: req.user._id
        });

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found or you are not authorized to view it."
            });
        }

        const entries = await EventRegistration.find({
            event: event._id
        })
            .populate("participant", "name email division")
            .populate("captain", "name email division")
            .populate("members.participant", "name email division")
            .populate("originalCaptain", "name email division")
            .populate("originalMembers.participant", "name email division")
            .sort({ submittedAt: 1, createdAt: 1 });

        const confirmedCount = entries.filter(
            entry => entry.status === "Confirmed"
        ).length;

        const waitingCount = entries.filter(
            entry => entry.status === "Waiting"
        ).length;

        const vacancies = Math.max(
            0,
            event.capacity - confirmedCount
        );

        const detailedEntries = [];

        for (const entry of entries) {
            const members = entry.entryType === "Team"
                ? entry.members.map(member => member.participant)
                : [entry.participant];

            const blockingMembers = [];

            // Check each member's confirmed festival entry allowance.
            for (const member of members) {
                if (!member?._id) {
                    continue;
                }

                const confirmedEntries =
                    await EventRegistration.countDocuments({
                        status: "Confirmed",
                        $or: [
                            { participant: member._id },
                            { "members.participant": member._id }
                        ]
                    });

                if (confirmedEntries >= 5) {
                    blockingMembers.push({
                        participant: member,
                        confirmedEntries
                    });
                }
            }

            detailedEntries.push({
                entry,
                isBlocked: entry.status === "Waiting" &&
                    blockingMembers.length > 0,
                blockingMembers
            });
        }

        return res.status(200).json({
            success: true,

            event: {
                id: event._id,
                code: event.code,
                title: event.title,
                format: event.format,
                capacity: event.capacity,
                occupiedPlaces: confirmedCount,
                vacancies,
                queueSize: waitingCount
            },

            summary: {
                totalEntries: entries.length,
                confirmed: confirmedCount,
                waiting: waitingCount,
                withdrawn: entries.filter(
                    entry => entry.status === "Withdrawn"
                ).length,
                expired: entries.filter(
                    entry => entry.status === "Expired"
                ).length,
                draft: entries.filter(
                    entry => entry.status === "Draft"
                ).length
            },

            count: detailedEntries.length,
            entries: detailedEntries
        });

    } catch (error) {
        console.error("Get event entries error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve event entries."
        });
    }
};

export default getEventEntries;
