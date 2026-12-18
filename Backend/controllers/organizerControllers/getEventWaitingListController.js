
import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";

const divisionPriority = {
    B: 1,
    A: 2,
    C: 3
};

const getEventWaitingList = async (req, res) => {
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

        const waitingEntries = await EventRegistration.find({
            event: event._id,
            status: "Waiting"
        })
            .populate("participant", "name email division")
            .populate("captain", "name email division")
            .populate("members.participant", "name email division")
            .sort({
                submittedAt: 1,
                createdAt: 1,
                _id: 1
            });

        // Apply division priority: B, A, C.
        waitingEntries.sort((a, b) => {
            const divisionA =
                divisionPriority[a.submissionDivision] || 4;

            const divisionB =
                divisionPriority[b.submissionDivision] || 4;

            if (divisionA !== divisionB) {
                return divisionA - divisionB;
            }

            const timeA = new Date(
                a.submittedAt || a.createdAt
            ).getTime();

            const timeB = new Date(
                b.submittedAt || b.createdAt
            ).getTime();

            if (timeA !== timeB) {
                return timeA - timeB;
            }

            return a._id.toString().localeCompare(b._id.toString());
        });

        const waitingList = [];

        for (let index = 0; index < waitingEntries.length; index++) {
            const entry = waitingEntries[index];

            const members = entry.entryType === "Team"
                ? entry.members.map(member => member.participant)
                : [entry.participant];

            const blockingMembers = [];

            // Identify members who have reached the five-entry limit.
            for (const member of members) {
                if (!member?._id) {
                    continue;
                }

                const confirmedCount =
                    await EventRegistration.countDocuments({
                        status: "Confirmed",
                        $or: [
                            { participant: member._id },
                            { "members.participant": member._id }
                        ]
                    });

                if (confirmedCount >= 5) {
                    blockingMembers.push({
                        participant: member,
                        confirmedEntries: confirmedCount
                    });
                }
            }

            waitingList.push({
                position: index + 1,
                submissionDivision: entry.submissionDivision,
                submittedAt: entry.submittedAt,
                isBlocked: blockingMembers.length > 0,
                blockingMembers,
                entry
            });
        }

        const occupiedPlaces = await EventRegistration.countDocuments({
            event: event._id,
            status: "Confirmed"
        });

        return res.status(200).json({
            success: true,
            event: {
                id: event._id,
                code: event.code,
                title: event.title,
                capacity: event.capacity,
                occupiedPlaces,
                vacancies: Math.max(0, event.capacity - occupiedPlaces)
            },
            queueSize: waitingList.length,
            waitingList
        });

    } catch (error) {
        console.error("Get event waiting list error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve the event waiting list."
        });
    }
};

export default getEventWaitingList;
