import Event from "../models/Event.js";
import { requiredVenueSeats } from "./publicProgramme.js";

// Scheduled, non-cancelled allocations per venue with the seats each one
// requires (workshop: advertised places; competition: 4 per team).
export const loadVenueAllocations = async (venueIds, session = null) => {
    const map = new Map(venueIds.map((id) => [String(id), []]));
    if (venueIds.length === 0) return map;

    let query = Event.find({
        venue: { $in: venueIds },
        isScheduled: true,
        isCancelled: { $ne: true }
    }).select("code title format capacity festivalDay sessionStart sessionEnd venue");
    if (session) query = query.session(session);
    const events = await query;

    for (const event of events) {
        const list = map.get(String(event.venue));
        if (!list) continue;
        list.push({
            eventId: event._id,
            eventCode: event.code,
            eventTitle: event.title,
            format: event.format,
            advertisedCapacity: event.capacity,
            capacityUnit: event.format === "Competition" ? "team places" : "participant places",
            requiredSeats: requiredVenueSeats(event),
            festivalDay: event.festivalDay,
            sessionStart: event.sessionStart,
            sessionEnd: event.sessionEnd
        });
    }
    for (const list of map.values()) {
        list.sort((a, b) =>
            (a.festivalDay ?? 99) - (b.festivalDay ?? 99) ||
            new Date(a.sessionStart || 0) - new Date(b.sessionStart || 0) ||
            a.eventCode.localeCompare(b.eventCode));
    }
    return map;
};

export const formatVenueWithAllocations = (venue, allocations = []) => {
    const maxRequiredSeats = allocations.reduce(
        (max, allocation) => Math.max(max, allocation.requiredSeats), 0);
    return {
        _id: venue._id,
        id: venue._id,
        code: venue.code,
        name: venue.name,
        capacity: venue.capacity,
        allocations,
        allocationCount: allocations.length,
        maxRequiredSeats,
        // Smallest capacity that still preserves every existing allocation.
        minimumCapacity: Math.max(1, maxRequiredSeats),
        headroomSeats: venue.capacity - maxRequiredSeats,
        createdAt: venue.createdAt,
        updatedAt: venue.updatedAt
    };
};

// Allocations that would no longer fit at a proposed capacity.
export const allocationsExceedingCapacity = (allocations, capacity) =>
    allocations.filter((allocation) => allocation.requiredSeats > capacity);
