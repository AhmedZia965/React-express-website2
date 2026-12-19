import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import EventRegistration from "../../models/EventRegistration.js";
import Invoice from "../../models/Invoice.js";
import Attendance from "../../models/Attendance.js";

const getAllEvents = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const clock = festival.festivalClock;

        const events = await Event.find()
            .populate("organizer", "name email")
            .sort({ createdAt: -1 });

        const eventIds = events.map((event) => event._id);
        const [registrations, invoices, attendances] = await Promise.all([
            EventRegistration.find({ event: { $in: eventIds } })
                .select("event status").lean(),
            Invoice.find({ event: { $in: eventIds } })
                .select("event refundEntitlement refundPaid refundDue balanceDue")
                .lean(),
            Attendance.find({ event: { $in: eventIds } })
                .select("event isFinalized").lean()
        ]);

        const statsByEvent = new Map();
        const statsFor = (id) => {
            const key = id.toString();
            if (!statsByEvent.has(key)) {
                statsByEvent.set(key, {
                    entryCounts: {},
                    activeEntries: 0,
                    invoiceCount: 0,
                    refundEntitlement: 0,
                    refundPaid: 0,
                    refundDue: 0,
                    outstandingBalance: 0,
                    attendanceOpened: false,
                    attendanceFinalized: false
                });
            }
            return statsByEvent.get(key);
        };
        for (const registration of registrations) {
            const stats = statsFor(registration.event);
            stats.entryCounts[registration.status] =
                (stats.entryCounts[registration.status] || 0) + 1;
            if (["Draft", "Waiting", "Confirmed"].includes(registration.status)) {
                stats.activeEntries += 1;
            }
        }
        for (const invoice of invoices) {
            const stats = statsFor(invoice.event);
            stats.invoiceCount += 1;
            stats.refundEntitlement += invoice.refundEntitlement || 0;
            stats.refundPaid += invoice.refundPaid || 0;
            stats.refundDue += invoice.refundDue || 0;
            stats.outstandingBalance += invoice.balanceDue || 0;
        }
        for (const attendance of attendances) {
            const stats = statsFor(attendance.event);
            stats.attendanceOpened = true;
            stats.attendanceFinalized = Boolean(attendance.isFinalized);
        }

        const eventsWithStatus = events.map(event => {
            let status = "Upcoming";

            if (event.isCancelled) {
                status = "Cancelled";
            } else if (clock >= event.closingTime) {
                status = "Closed";
            } else if (clock >= event.openingTime) {
                status = "Open";
            }

            const stats = statsFor(event._id);
            const canCancel = Boolean(
                event.isPublished && !event.isCancelled &&
                !stats.attendanceOpened);
            const canDelete = Boolean(
                !event.isPublished && !event.isCancelled &&
                !stats.attendanceOpened && stats.invoiceCount === 0 &&
                (stats.entryCounts.Confirmed || 0) === 0 &&
                (stats.entryCounts.Waiting || 0) === 0);

            return {
                ...event.toObject(),
                status,
                ...stats,
                canCancel,
                canCancelReason: canCancel
                    ? null
                    : event.isCancelled
                        ? "This event has already been cancelled."
                        : !event.isPublished
                            ? "Only published events can be cancelled."
                            : "Attendance has already opened for this event.",
                canDelete,
                deleteBlockedReason: canDelete
                    ? null
                    : "Published, cancelled or financially active events cannot be deleted; cancel instead to preserve history."
            };
        });

        return res.status(200).json({
            success: true,
            count: eventsWithStatus.length,
            festivalClock: clock,
            events: eventsWithStatus
        });

    } catch (error) {
        console.error("Get all events error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve festival events."
        });
    }
};

export default getAllEvents;
