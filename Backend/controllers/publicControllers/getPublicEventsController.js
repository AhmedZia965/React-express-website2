import mongoose from "mongoose";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";
import {
    formatPublicEvent,
    loadPublicEventCounts,
    loadCancellations,
    compareScheduledEvents,
    compareUnscheduledEvents,
    compareCancelledEvents
} from "../../utils/publicProgramme.js";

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

        // --- Validate filters -------------------------------------------------
        const { day, venue, format, state, q } = req.query;
        let dayFilter = null;
        if (day !== undefined && day !== "" && day !== "All") {
            dayFilter = Number(day);
            if (![1, 2, 3].includes(dayFilter)) {
                return res.status(400).json({
                    success: false,
                    message: "Day filter must be 1, 2 or 3."
                });
            }
        }
        if (format && !["All", "Workshop", "Competition"].includes(format)) {
            return res.status(400).json({
                success: false,
                message: "Format filter must be Workshop or Competition."
            });
        }
        if (state && !["All", "Upcoming", "Open", "Closed", "Cancelled"].includes(state)) {
            return res.status(400).json({
                success: false,
                message: "State filter must be Upcoming, Open, Closed or Cancelled."
            });
        }

        const venues = await Venue.find().select("code name capacity").sort({ code: 1 });
        let venueFilter = null;
        if (venue && venue !== "All") {
            venueFilter = mongoose.Types.ObjectId.isValid(venue)
                ? venues.find((v) => String(v._id) === String(venue))
                : venues.find((v) => v.code === String(venue).trim().toUpperCase());
            if (!venueFilter) {
                return res.status(400).json({
                    success: false,
                    message: "Venue filter does not match a festival venue."
                });
            }
        }

        const events = await Event.find({ isPublished: true })
            .select("code title format fee capacity openingTime closingTime festivalDay venue sessionStart sessionEnd isScheduled isCancelled cancelledAt")
            .populate("venue", "code name capacity");

        const [counts, cancellations] = await Promise.all([
            loadPublicEventCounts(events, req.user?._id || null),
            loadCancellations(events)
        ]);

        let formatted = events.map((event) => formatPublicEvent(event, {
            currentTime,
            ...counts.get(String(event._id)),
            cancellation: cancellations.get(String(event._id)) || null
        }));

        // Search / format / state apply to every section.
        if (q) {
            const needle = String(q).trim().toLowerCase();
            formatted = formatted.filter((event) =>
                event.title.toLowerCase().includes(needle) ||
                event.code.toLowerCase().includes(needle));
        }
        if (format && format !== "All") {
            formatted = formatted.filter((event) => event.format === format);
        }
        if (state && state !== "All") {
            formatted = formatted.filter((event) => event.state === state);
        }

        const scheduledAll = formatted.filter((e) => e.scheduleStatus === "Scheduled")
            .sort(compareScheduledEvents);
        const unscheduledEvents = formatted.filter((e) => e.scheduleStatus === "Unscheduled")
            .sort(compareUnscheduledEvents);
        const cancelledEvents = formatted.filter((e) => e.scheduleStatus === "Cancelled")
            .sort(compareCancelledEvents);

        // Day/venue filters narrow the scheduled programme only. Unscheduled
        // and cancelled events have no day/venue, so they are returned in
        // their own sections instead of silently disappearing.
        const scheduledEvents = scheduledAll.filter((event) =>
            (dayFilter === null || event.festivalDay === dayFilter) &&
            (!venueFilter || String(event.venue?._id) === String(venueFilter._id)));

        const days = [1, 2, 3]
            .filter((d) => dayFilter === null || d === dayFilter)
            .map((d) => {
                const dayEvents = scheduledEvents.filter((e) => e.festivalDay === d);
                const byVenue = new Map();
                for (const event of dayEvents) {
                    const key = String(event.venue?._id || "unassigned");
                    if (!byVenue.has(key)) {
                        byVenue.set(key, { venue: event.venue || null, events: [] });
                    }
                    byVenue.get(key).events.push(event);
                }
                return {
                    day: d,
                    venues: [...byVenue.values()].sort((a, b) =>
                        String(a.venue?.code || "").localeCompare(String(b.venue?.code || ""))),
                    events: dayEvents
                };
            });

        const visibleEvents = [...scheduledEvents, ...unscheduledEvents, ...cancelledEvents];

        return res.status(200).json({
            success: true,
            count: visibleEvents.length,
            // Backwards-compatible flat list (scheduled first, chronological).
            events: visibleEvents,
            programme: {
                days,
                scheduledEvents,
                unscheduledEvents,
                cancelledEvents
            },
            venues: venues.map((v) => ({
                _id: v._id, id: v._id, code: v.code, name: v.name, capacity: v.capacity
            })),
            festival: {
                name: festival.name,
                startDate: festival.startDate,
                endDate: festival.endDate,
                festivalClock: currentTime
            },
            filters: {
                day: dayFilter,
                venue: venueFilter ? venueFilter.code : null,
                format: format && format !== "All" ? format : null,
                state: state && state !== "All" ? state : null,
                q: q || null,
                note: (dayFilter !== null || venueFilter)
                    ? "Day/venue filters apply to the scheduled programme; unscheduled and cancelled events are listed separately."
                    : null
            }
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
