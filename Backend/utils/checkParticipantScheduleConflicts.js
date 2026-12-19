
import Event from "../models/Event.js";
import EventRegistration from "../models/EventRegistration.js";

const checkParticipantScheduleConflicts = async (
    event,
    memberIds,
    session
) => {
    if (
        event.isCancelled ||
        !event.isScheduled ||
        !event.festivalDay ||
        !event.sessionStart ||
        !event.sessionEnd ||
        !memberIds ||
        memberIds.length === 0
    ) {
        return [];
    }

    const uniqueMemberIds = [
        ...new Set(memberIds.map(id => id.toString()))
    ];

    // Find other scheduled events with overlapping sessions.
    const overlappingEvents = await Event.find({
        _id: { $ne: event._id },
        isCancelled: { $ne: true },
        isScheduled: true,
        festivalDay: event.festivalDay,
        sessionStart: { $lt: event.sessionEnd },
        sessionEnd: { $gt: event.sessionStart }
    })
        .select("_id code title festivalDay sessionStart sessionEnd")
        .session(session)
        .lean();

    if (overlappingEvents.length === 0) {
        return [];
    }

    const overlappingEventIds = overlappingEvents.map(
        overlappingEvent => overlappingEvent._id
    );

    // Find confirmed entries belonging to overlapping events.
    const confirmedEntries = await EventRegistration.find({
        event: { $in: overlappingEventIds },
        status: "Confirmed",
        $or: [
            {
                participant: { $in: uniqueMemberIds }
            },
            {
                captain: { $in: uniqueMemberIds }
            },
            {
                "members.participant": { $in: uniqueMemberIds }
            }
        ]
    })
        .select("event participant captain members")
        .session(session)
        .lean();

    const eventMap = new Map(
        overlappingEvents.map(overlappingEvent => [
            overlappingEvent._id.toString(),
            overlappingEvent
        ])
    );

    const conflicts = [];

    for (const entry of confirmedEntries) {
        const entryMemberIds = new Set([
            ...(entry.participant
                ? [entry.participant.toString()]
                : []),

            ...(entry.captain
                ? [entry.captain.toString()]
                : []),

            ...(entry.members || []).map(member =>
                member.participant.toString()
            )
        ]);

        for (const memberId of uniqueMemberIds) {
            if (entryMemberIds.has(memberId)) {
                const conflictingEvent = eventMap.get(
                    entry.event.toString()
                );

                conflicts.push({
                    memberId,
                    eventId: conflictingEvent._id,
                    eventCode: conflictingEvent.code,
                    eventTitle: conflictingEvent.title,
                    festivalDay: conflictingEvent.festivalDay,
                    sessionStart: conflictingEvent.sessionStart,
                    sessionEnd: conflictingEvent.sessionEnd
                });
            }
        }
    }

    return conflicts;
};

export default checkParticipantScheduleConflicts;
