import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";
import EventRegistration from "../../models/EventRegistration.js";
import Attendance from "../../models/Attendance.js";
import CompetitionResult from "../../models/CompetitionResult.js";
import AuditLog from "../../models/AuditLog.js";

const getPKTDate = (date) => {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
};

const createError = (message, statusCode = 400, code = undefined) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (code) error.code = code;
    return error;
};

const EDITABLE_FIELDS = [
    "title",
    "description",
    "format",
    "capacity",
    "fee",
    "openingTime",
    "closingTime"
];

// Plain-object view that always carries a concrete eventVersion,
// including for legacy events created before the field existed.
const eventView = (event) => ({
    ...event.toObject(),
    eventVersion: event.eventVersion || 0
});

// Organizer event edit, hardened:
// - expectedEventVersion (optional) guards against stale editors:
//   a genuine change based on an old version is a 409 carrying the
//   current event, so the client can refresh instead of overwriting.
// - An identical resubmission (every submitted editable value already
//   equals the stored value) is a replay: 200 with unchanged:true, no
//   version bump, no audit entry, regardless of expectedEventVersion
//   (a retry after a lost response legitimately carries the previous
//   version). The publication/attendance/cancelled locks below still
//   apply first: once locked, no edit request is accepted at all.
// - Capacity (in entries) cannot drop below the confirmed-entry
//   count, and format cannot change once entries exist or the event
//   is scheduled. Results publication and opened/finalized
//   attendance lock all edits.
// - A genuine change runs in a transaction under the festival lock,
//   bumps eventVersion and is audited at festival-clock time with
//   before/after for the changed fields only.
const updateEvent = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                code: "INVALID_EVENT_ID",
                message: "Invalid event ID."
            });
        }

        const body = req.body || {};
        const { expectedEventVersion } = body;

        if (
            expectedEventVersion !== undefined &&
            (!Number.isInteger(expectedEventVersion) ||
                expectedEventVersion < 0)
        ) {
            return res.status(400).json({
                success: false,
                code: "INVALID_EVENT_VERSION",
                message: "expectedEventVersion must be a non-negative whole number."
            });
        }

        let responseData;

        await session.withTransaction(async () => {
            // Serialize against scheduling, venue changes, registration
            // and attendance, which take the same festival lock.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                {
                    $inc: {
                        scheduleVersion: 1,
                        registrationVersion: 1
                    }
                },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw createError("Festival has not been configured.", 400);
            }

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            ).session(session);

            if (!festival?.festivalClock) {
                throw createError("Festival has not been configured.", 400);
            }

            const event = await Event.findOne({
                _id: id,
                organizer: req.user._id
            }).session(session);

            if (!event) {
                throw createError(
                    "Event not found or you do not own this event.",
                    404
                );
            }

            if (event.isCancelled) {
                throw createError(
                    "A cancelled event cannot be edited or reopened.",
                    409,
                    "EVENT_CANCELLED"
                );
            }

            if (body.code !== undefined) {
                throw createError("Event code cannot be changed.", 400);
            }

            const submittedFields = Object.keys(body).filter(
                (field) => field !== "expectedEventVersion"
            );

            if (submittedFields.length === 0) {
                throw createError(
                    "At least one event field must be provided.",
                    400
                );
            }

            const isOpen = festival.festivalClock >= event.openingTime;

            for (const field of submittedFields) {
                if (!EDITABLE_FIELDS.includes(field)) {
                    throw createError(
                        `Field '${field}' cannot be updated.`,
                        400
                    );
                }

                if (isOpen && !["title", "description"].includes(field)) {
                    throw createError(
                        "Only title and description can be edited after an event opens.",
                        400
                    );
                }
            }

            // Validate and normalize every submitted value before
            // deciding whether anything actually changes.
            const submitted = {};

            for (const field of submittedFields) {
                if (["title", "description"].includes(field)) {
                    if (
                        typeof body[field] !== "string" ||
                        !body[field].trim()
                    ) {
                        throw createError(
                            `${field} cannot be empty.`,
                            400
                        );
                    }

                    submitted[field] = body[field].trim();
                } else if (field === "format") {
                    if (!["Workshop", "Competition"].includes(body.format)) {
                        throw createError("Invalid event format.", 400);
                    }

                    submitted.format = body.format;
                } else if (field === "capacity") {
                    if (
                        !Number.isInteger(body.capacity) ||
                        body.capacity < 1 ||
                        body.capacity > 24
                    ) {
                        throw createError(
                            "Capacity must be a whole number between 1 and 24.",
                            400
                        );
                    }

                    submitted.capacity = body.capacity;
                } else if (field === "fee") {
                    if (
                        !Number.isInteger(body.fee) ||
                        body.fee < 0 ||
                        body.fee > 5000
                    ) {
                        throw createError(
                            "Fee must be a whole number between 0 and 5000.",
                            400
                        );
                    }

                    submitted.fee = body.fee;
                } else if (field === "openingTime" || field === "closingTime") {
                    const date = new Date(body[field]);

                    if (Number.isNaN(date.getTime())) {
                        throw createError(`Invalid ${field}.`, 400);
                    }

                    submitted[field] = date;
                }
            }

            // Publication and attendance locks reject every edit,
            // including an otherwise-identical resubmission.
            const publishedResult = await CompetitionResult.findOne({
                event: event._id
            })
                .select("_id")
                .session(session);

            if (publishedResult) {
                throw createError(
                    "Results have been published for this event; it can no longer be edited.",
                    409,
                    "RESULTS_PUBLISHED"
                );
            }

            const attendance = await Attendance.findOne({
                event: event._id
            })
                .select("isFinalized")
                .session(session);

            if (attendance) {
                throw createError(
                    attendance.isFinalized
                        ? "Attendance has been finalized for this event; it can no longer be edited."
                        : "Attendance has been opened for this event; it can no longer be edited.",
                    409,
                    attendance.isFinalized
                        ? "ATTENDANCE_FINALIZED"
                        : "ATTENDANCE_OPENED"
                );
            }

            const currentVersion = event.eventVersion || 0;

            const changedFields = submittedFields.filter((field) => {
                const current = event[field];
                const next = submitted[field];
                if (current instanceof Date || next instanceof Date) {
                    return (
                        new Date(current).getTime() !==
                        new Date(next).getTime()
                    );
                }
                return current !== next;
            });

            // Identical retry: nothing to change, nothing to audit,
            // and the expected version may legitimately be the
            // previous one from before the lost response.
            if (changedFields.length === 0) {
                responseData = {
                    unchanged: true,
                    event: { ...eventView(event), unchanged: true }
                };
                return;
            }

            if (
                expectedEventVersion !== undefined &&
                expectedEventVersion !== currentVersion
            ) {
                const error = createError(
                    "This event has changed since you loaded it. Refresh and try again.",
                    409,
                    "STALE_EVENT_VERSION"
                );
                error.currentEvent = eventView(event);
                throw error;
            }

            const merged = {
                title: event.title,
                description: event.description,
                format: event.format,
                capacity: event.capacity,
                fee: event.fee,
                openingTime: event.openingTime,
                closingTime: event.closingTime,
                ...submitted
            };

            if (merged.closingTime <= merged.openingTime) {
                throw createError(
                    "Closing time must be after opening time.",
                    400
                );
            }

            // Validate event times against festival boundaries in PKT.
            const festivalStartDay = getPKTDate(festival.startDate);
            const festivalEndDay = getPKTDate(festival.endDate);

            const festivalStart = new Date(
                `${festivalStartDay}T00:00:00+05:00`
            );

            const festivalEndExclusive = new Date(
                `${festivalEndDay}T00:00:00+05:00`
            );

            festivalEndExclusive.setUTCDate(
                festivalEndExclusive.getUTCDate() + 1
            );

            if (
                merged.openingTime < festivalStart ||
                merged.closingTime > festivalEndExclusive
            ) {
                throw createError(
                    "Event opening and closing times must fall within the festival period.",
                    400
                );
            }

            if (changedFields.includes("format")) {
                if (event.isScheduled) {
                    throw createError(
                        "Format cannot be changed after an event has been scheduled.",
                        400,
                        "FORMAT_LOCKED"
                    );
                }

                const activeEntryCount =
                    await EventRegistration.countDocuments({
                        event: event._id,
                        status: { $in: ["Draft", "Waiting", "Confirmed"] }
                    }).session(session);

                if (activeEntryCount > 0) {
                    throw createError(
                        "Format cannot be changed after entries have been submitted for this event.",
                        400,
                        "FORMAT_LOCKED"
                    );
                }
            }

            if (changedFields.includes("capacity")) {
                // Capacity is counted in entries, not participants.
                const confirmedCount =
                    await EventRegistration.countDocuments({
                        event: event._id,
                        status: "Confirmed"
                    }).session(session);

                if (submitted.capacity < confirmedCount) {
                    const error = createError(
                        `Capacity cannot be set below the ${confirmedCount} confirmed ${confirmedCount === 1 ? "entry" : "entries"} for this event.`,
                        409,
                        "CAPACITY_BELOW_CONFIRMED"
                    );
                    error.confirmedCount = confirmedCount;
                    throw error;
                }

                // A scheduled event must keep fitting its allocated venue.
                if (event.isScheduled && event.venue) {
                    const venue = await Venue.findById(event.venue)
                        .session(session);

                    const requiredSeats = merged.format === "Competition"
                        ? merged.capacity * 4
                        : merged.capacity;

                    if (!venue || venue.capacity < requiredSeats) {
                        throw createError(
                            `This event would require ${requiredSeats} seats, but its venue${venue ? ` ${venue.code} has only ${venue.capacity}` : " was not found"}.`,
                            400
                        );
                    }
                }
            }

            const before = {};
            const after = {};
            for (const field of changedFields) {
                before[field] = event[field];
                after[field] = submitted[field];
                event[field] = submitted[field];
            }

            event.eventVersion = currentVersion + 1;
            await event.save({ session });

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name,
                    action: "EventUpdated",
                    entityType: "Event",
                    entity: event._id,
                    event: event._id,
                    occurredAt: festival.festivalClock,
                    before,
                    after,
                    details: {
                        eventCode: event.code,
                        changedFields,
                        eventVersion: event.eventVersion
                    }
                }],
                { session, ordered: true }
            );

            responseData = {
                unchanged: false,
                event: { ...eventView(event), unchanged: false }
            };
        });

        return res.status(200).json({
            success: true,
            message: responseData.unchanged
                ? "Event already has these details."
                : "Event updated successfully.",
            unchanged: responseData.unchanged,
            eventVersion: responseData.event.eventVersion,
            event: responseData.event
        });

    } catch (error) {
        if (!error.statusCode) {
            console.error("Update event error:", error);
        }

        return res.status(error.statusCode || 500).json({
            success: false,
            ...(error.code ? { code: error.code } : {}),
            message: error.statusCode
                ? error.message
                : "Failed to update event.",
            ...(error.currentEvent
                ? { currentEvent: error.currentEvent }
                : {}),
            ...(error.confirmedCount !== undefined
                ? { confirmedCount: error.confirmedCount }
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default updateEvent;
