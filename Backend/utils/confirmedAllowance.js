import EventRegistration from "../models/EventRegistration.js";

// Five-entry allowance (Section 4): only confirmed entries consume it.
// A confirmed entry on a cancelled event is not a live commitment
// (cancellation normally withdraws it), so it never consumes allowance.
// Used by registration, team submission, waiting settlement and the
// participant schedule so every path counts identically.

export const MAXIMUM_CONFIRMED_ENTRIES = 5;

export const countConfirmedEntries = async (participantId, session) => {
    const query = EventRegistration.find({
        status: "Confirmed",
        $or: [
            { participant: participantId },
            { "members.participant": participantId }
        ]
    })
        .select("event")
        .populate({ path: "event", select: "isCancelled" })
        .lean();

    if (session) {
        query.session(session);
    }

    const confirmed = await query;

    return confirmed.filter(
        (entry) => entry.event && !entry.event.isCancelled
    ).length;
};
