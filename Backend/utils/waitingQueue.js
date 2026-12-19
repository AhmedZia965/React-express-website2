// Shared waiting-list ordering (Section 4).
// Division priority B > A > C; within a division earlier submissions
// first; the per-event submission sequence resolves identical
// timestamps; the entry id is the final deterministic tie-break.
// Settlement and the participant schedule must agree on this order,
// so both use this comparator.

export const divisionPriority = {
    B: 1,
    A: 2,
    C: 3
};

export const compareWaitingEntries = (a, b) => {
    const divisionA = divisionPriority[a.submissionDivision] || 4;
    const divisionB = divisionPriority[b.submissionDivision] || 4;

    if (divisionA !== divisionB) {
        return divisionA - divisionB;
    }

    const timeA = new Date(a.submittedAt || a.createdAt).getTime();
    const timeB = new Date(b.submittedAt || b.createdAt).getTime();

    if (timeA !== timeB) {
        return timeA - timeB;
    }

    const sequenceA = a.submissionSequence;
    const sequenceB = b.submissionSequence;

    if (
        sequenceA !== null &&
        sequenceA !== undefined &&
        sequenceB !== null &&
        sequenceB !== undefined &&
        sequenceA !== sequenceB
    ) {
        return sequenceA - sequenceB;
    }

    return a._id.toString().localeCompare(b._id.toString());
};

// 1-based queue position of every waiting entry, keyed by entry id.
// `waitingEntries` may span several events; positions are per event.
export const queuePositionsByEntryId = (waitingEntries) => {
    const byEvent = new Map();

    for (const entry of waitingEntries) {
        const eventId = entry.event?._id
            ? entry.event._id.toString()
            : entry.event.toString();

        if (!byEvent.has(eventId)) {
            byEvent.set(eventId, []);
        }

        byEvent.get(eventId).push(entry);
    }

    const positions = new Map();

    for (const entries of byEvent.values()) {
        [...entries]
            .sort(compareWaitingEntries)
            .forEach((entry, index) => {
                positions.set(entry._id.toString(), index + 1);
            });
    }

    return positions;
};
