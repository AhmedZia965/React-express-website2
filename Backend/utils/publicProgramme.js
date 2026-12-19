import EventRegistration from "../models/EventRegistration.js";
import EventCancellation from "../models/EventCancellation.js";

// Seats a venue must provide for an event's advertised capacity.
// Workshops admit individuals (1 seat each); competitions admit teams
// (4 seats per team), regardless of current enrolment.
export const requiredVenueSeats = (event) =>
    event.format === "Competition" ? event.capacity * 4 : event.capacity;

export const remainingPlacesUnit = (event) =>
    event.format === "Competition" ? "team places" : "participant places";

export const registrationState = (event, currentTime) => {
    if (event.isCancelled) return "Cancelled";
    if (currentTime < event.openingTime) return "Upcoming";
    if (currentTime < event.closingTime) return "Open";
    return "Closed";
};

const publicCancellation = (cancellation, event) => {
    if (!event.isCancelled) return null;
    if (!cancellation) {
        // Cancelled flag without a preserved record (legacy data): still
        // distinguishable publicly, never presented as unscheduled.
        return {
            reason: null,
            cancelledAt: event.cancelledAt || null,
            previousSchedule: null
        };
    }
    const snap = cancellation.scheduleSnapshot || {};
    return {
        reason: cancellation.reason,
        cancelledAt: cancellation.cancelledAt,
        previousSchedule: {
            festivalDay: snap.festivalDay ? Number(snap.festivalDay) : null,
            venueCode: snap.venueCode || null,
            venueName: snap.venueName || null,
            sessionStart: snap.sessionStart || null,
            sessionEnd: snap.sessionEnd || null
        }
    };
};

// Build the public payload for one event. Never includes rosters or
// participant identities; myStatus is only the caller's own status.
export const formatPublicEvent = (event, {
    currentTime,
    occupied = 0,
    queueSize = 0,
    myStatus = null,
    cancellation = null,
    includeDescription = false
}) => {
    const state = registrationState(event, currentTime);
    const isCancelled = Boolean(event.isCancelled);
    const remainingPlaces = isCancelled
        ? 0
        : Math.max(0, event.capacity - occupied);
    const unit = remainingPlacesUnit(event);

    return {
        _id: event._id,
        id: event._id,
        code: event.code,
        title: event.title,
        ...(includeDescription ? { description: event.description } : {}),
        format: event.format,
        fee: event.fee,
        capacity: event.capacity,
        capacityUnit: unit,
        occupied,
        vacancies: remainingPlaces,
        remainingPlaces,
        remainingPlacesUnit: unit,
        remainingPlacesLabel: `${remainingPlaces} ${unit} remaining`,
        requiredVenueSeats: requiredVenueSeats(event),
        queueSize,
        openingTime: event.openingTime,
        closingTime: event.closingTime,
        state,
        isCancelled,
        cancellation: publicCancellation(cancellation, event),
        isRegistrable: !isCancelled && state === "Open",
        festivalDay: isCancelled ? null : event.festivalDay,
        venue: isCancelled ? null : event.venue,
        sessionStart: isCancelled ? null : event.sessionStart,
        sessionEnd: isCancelled ? null : event.sessionEnd,
        isScheduled: !isCancelled && Boolean(event.isScheduled),
        scheduleStatus: isCancelled
            ? "Cancelled"
            : event.isScheduled ? "Scheduled" : "Unscheduled",
        myStatus
    };
};

// Occupied/queue counts and the caller's own status for many events,
// without exposing anyone else's registration.
export const loadPublicEventCounts = async (events, userId = null) => {
    const ids = events.map((event) => event._id);
    const counts = new Map(ids.map((id) => [String(id), { occupied: 0, queueSize: 0, myStatus: null }]));
    if (ids.length === 0) return counts;

    const grouped = await EventRegistration.aggregate([
        { $match: { event: { $in: ids }, status: { $in: ["Confirmed", "Waiting"] } } },
        { $group: { _id: { event: "$event", status: "$status" }, total: { $sum: 1 } } }
    ]);
    for (const row of grouped) {
        const entry = counts.get(String(row._id.event));
        if (!entry) continue;
        if (row._id.status === "Confirmed") entry.occupied = row.total;
        if (row._id.status === "Waiting") entry.queueSize = row.total;
    }

    if (userId) {
        const mine = await EventRegistration.find({
            event: { $in: ids },
            status: { $in: ["Confirmed", "Waiting"] },
            $or: [
                { participant: userId },
                { captain: userId },
                { members: { $elemMatch: { participant: userId } } },
                { originalCaptain: userId },
                { originalMembers: { $elemMatch: { participant: userId } } }
            ]
        }).select("event status");
        for (const registration of mine) {
            const entry = counts.get(String(registration.event));
            if (entry) entry.myStatus = registration.status;
        }
    }
    return counts;
};

export const loadCancellations = async (events) => {
    const cancelledIds = events.filter((e) => e.isCancelled).map((e) => e._id);
    const map = new Map();
    if (cancelledIds.length === 0) return map;
    const records = await EventCancellation.find({ event: { $in: cancelledIds } })
        .select("event reason cancelledAt scheduleSnapshot");
    for (const record of records) map.set(String(record.event), record);
    return map;
};

export const compareScheduledEvents = (a, b) =>
    (a.festivalDay ?? 99) - (b.festivalDay ?? 99) ||
    new Date(a.sessionStart || 0) - new Date(b.sessionStart || 0) ||
    String(a.venue?.code || "").localeCompare(String(b.venue?.code || "")) ||
    a.code.localeCompare(b.code);

export const compareUnscheduledEvents = (a, b) =>
    new Date(a.closingTime) - new Date(b.closingTime) ||
    a.code.localeCompare(b.code);

export const compareCancelledEvents = (a, b) =>
    new Date(b.cancellation?.cancelledAt || 0) - new Date(a.cancellation?.cancelledAt || 0) ||
    a.code.localeCompare(b.code);
