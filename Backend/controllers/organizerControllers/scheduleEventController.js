
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";
import User from "../../models/User.js";
import EventRegistration from "../../models/EventRegistration.js";
import Notification from "../../models/Notification.js";
import Attendance from "../../models/Attendance.js";
import Evaluation from "../../models/Evaluation.js";
import AuditLog from "../../models/AuditLog.js";
import settleWaitingLists from "../../utils/settleWaitingLists.js";

const getPKTDate = (date) => {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
};

const createError = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

export const requiredVenueSeatsFor = (event) =>
    event.format === "Competition" ? event.capacity * 4 : event.capacity;

// Summary of the allocation currently stored for an event. Returned on
// stale-version and conflict rejections so the organizer can immediately
// see (and the UI can reload) the allocation that remains in force.
const currentScheduleSummary = (event, venueDoc = null) => ({
    eventId: event._id,
    eventCode: event.code,
    eventTitle: event.title,
    format: event.format,
    capacity: event.capacity,
    requiredVenueSeats: requiredVenueSeatsFor(event),
    isPublished: event.isPublished,
    isCancelled: event.isCancelled,
    isScheduled: event.isScheduled,
    festivalDay: event.festivalDay,
    venue: venueDoc
        ? {
            id: venueDoc._id,
            _id: venueDoc._id,
            code: venueDoc.code,
            name: venueDoc.name,
            capacity: venueDoc.capacity
        }
        : event.venue,
    sessionStart: event.sessionStart,
    sessionEnd: event.sessionEnd,
    assignedJudges: event.assignedJudges || [],
    scheduleVersion: event.scheduleVersion
});

const scheduleEvent = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "A valid event ID is required."
            });
        }

        const {
            festivalDay,
            venueId,
            sessionStart,
            sessionEnd,
            expectedScheduleVersion,
            judgeIds = []
        } = req.body;

        // Validate festival day.
        if (
            !Number.isInteger(festivalDay) ||
            festivalDay < 1 ||
            festivalDay > 3
        ) {
            return res.status(400).json({
                success: false,
                message: "Festival day must be between 1 and 3."
            });
        }

        // Validate venue ID.
        if (
            !venueId ||
            !mongoose.Types.ObjectId.isValid(venueId)
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid venue ID is required."
            });
        }

        // Validate schedule version.
        if (
            !Number.isInteger(expectedScheduleVersion) ||
            expectedScheduleVersion < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid expected schedule version is required."
            });
        }

        // Validate session times.
        // Only :00 and :30 are allowed.
        // Latest permitted time is 18:00.
        const timePattern = /^(?:(?:09|1[0-7]):(?:00|30)|18:00)$/;

        if (
            typeof sessionStart !== "string" ||
            typeof sessionEnd !== "string" ||
            !timePattern.test(sessionStart) ||
            !timePattern.test(sessionEnd)
        ) {
            return res.status(400).json({
                success: false,
                message: "Session times must be between 09:00 and 18:00, using only 00 or 30 minute intervals."
            });
        }

        // Validate judge IDs format.
        if (
            !Array.isArray(judgeIds) ||
            !judgeIds.every(id =>
                typeof id === "string" &&
                mongoose.Types.ObjectId.isValid(id)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid judge IDs."
            });
        }

        let responseData;

        await session.withTransaction(async () => {

            // Lock the festival against simultaneous scheduling
            // and registration changes.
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
                throw createError(
                    "Festival has not been configured.",
                    404
                );
            }

            const festival = await Festival.findOne().session(session);

            if (!festival) {
                throw createError(
                    "Festival has not been configured.",
                    404
                );
            }

            // Lock the event against simultaneous registration changes.
            const eventLock = await Event.updateOne(
                {
                    _id: req.params.id,
                    organizer: req.user._id
                },
                {
                    $inc: { registrationVersion: 1 }
                },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw createError(
                    "Event not found or you do not own this event.",
                    404
                );
            }

            const event = await Event.findOne({
                _id: req.params.id,
                organizer: req.user._id
            }).session(session);

            if (!event) {
                throw createError("Event not found.", 404);
            }

            // A cancelled event can never be (re)allocated.
            if (event.isCancelled) {
                const error = createError(
                    "A cancelled event cannot be scheduled.",
                    409
                );
                error.currentSchedule = currentScheduleSummary(event);
                throw error;
            }

            // Judge assignments become fixed when the first evaluation
            // is submitted; the panel cannot be swapped afterwards.
            const submittedEvaluation = await Evaluation.findOne({
                event: event._id,
                submittedScores: { $ne: null }
            }).session(session);

            if (submittedEvaluation) {
                const currentJudgeIds = (event.assignedJudges || [])
                    .map((judge) => judge.toString())
                    .sort();
                const requestedJudgeIds = [...judgeIds].sort();
                if (
                    currentJudgeIds.length !== requestedJudgeIds.length ||
                    currentJudgeIds.some(
                        (judgeId, index) =>
                            judgeId !== requestedJudgeIds[index]
                    )
                ) {
                    const error = createError(
                        "Judge assignments are fixed because an evaluation has already been submitted for this competition.",
                        409
                    );
                    error.currentSchedule =
                        currentScheduleSummary(event);
                    throw error;
                }
            }

            // Opening attendance fixes the venue, session and roster:
            // the allocation is frozen from that point on.
            const attendance = await Attendance.findOne({
                event: event._id
            }).session(session);

            if (attendance) {
                const error = createError(
                    attendance.isFinalized
                        ? "Attendance is final for this event; its schedule can no longer be changed."
                        : "Attendance has been opened for this event; its schedule is fixed.",
                    409
                );
                error.currentSchedule = currentScheduleSummary(event);
                throw error;
            }

            // Note: unpublished (draft) events may still be allocated,
            // preserving the existing organizer workflow (the schedule
            // link is offered for drafts). The allocation only becomes
            // public when the event is published, and a published event
            // awaiting allocation stays registrable as unscheduled.

            // Reject outdated schedule requests, even if the requested
            // time would otherwise be available.
            if (
                event.scheduleVersion !== expectedScheduleVersion
            ) {
                const currentVenue = event.venue
                    ? await Venue.findById(event.venue).session(session)
                    : null;
                const error = createError(
                    "This event's schedule has changed. Refresh and try again.",
                    409
                );
                error.currentSchedule =
                    currentScheduleSummary(event, currentVenue);
                throw error;
            }

            const isRescheduling = event.isScheduled;

            // Calculate the festival date for the selected day in PKT.
            const festivalStartDate = getPKTDate(festival.startDate);

            const [year, month, day] = festivalStartDate
                .split("-")
                .map(Number);

            const selectedDate = new Date(
                Date.UTC(year, month - 1, day + festivalDay - 1)
            );

            const selectedDateString = selectedDate
                .toISOString()
                .slice(0, 10);

            // Construct exact PKT session timestamps.
            const newSessionStart = new Date(
                `${selectedDateString}T${sessionStart}:00+05:00`
            );

            const newSessionEnd = new Date(
                `${selectedDateString}T${sessionEnd}:00+05:00`
            );

            if (
                Number.isNaN(newSessionStart.getTime()) ||
                Number.isNaN(newSessionEnd.getTime()) ||
                newSessionEnd <= newSessionStart
            ) {
                throw createError(
                    "Session end time must be after its start time."
                );
            }

            // Check venue.
            const venue = await Venue.findById(venueId).session(session);

            if (!venue) {
                throw createError("Selected venue was not found.", 404);
            }

            // Workshop: one seat per advertised place.
            // Competition: four seats per advertised team.
            const requiredSeats = requiredVenueSeatsFor(event);

            if (venue.capacity < requiredSeats) {
                throw createError(
                    `This event requires ${requiredSeats} seats, but venue ${venue.code} has only ${venue.capacity}.`
                );
            }

            // Validate the assigned judges.
            let assignedJudges = [];

            if (event.format === "Competition") {

                if (
                    judgeIds.length !== 3 ||
                    new Set(judgeIds.map(id => id.toString())).size !== 3
                ) {
                    throw createError(
                        "Every competition requires exactly three distinct judges."
                    );
                }

                assignedJudges = await User.find({
                    _id: { $in: judgeIds },
                    role: "Judge"
                })
                    .select("_id name")
                    .session(session);

                if (assignedJudges.length !== 3) {
                    throw createError(
                        "One or more selected users are not valid judges."
                    );
                }

            } else if (judgeIds.length > 0) {
                throw createError(
                    "Workshops do not require assigned judges."
                );
            }

            // Find other events with overlapping sessions.
            // Intervals use [start, end), allowing back-to-back sessions.
            const overlappingEvents = await Event.find({
                _id: { $ne: event._id },
                isScheduled: true,
                festivalDay,
                sessionStart: { $lt: newSessionEnd },
                sessionEnd: { $gt: newSessionStart }
            })
                .select(
                    "_id code title venue festivalDay sessionStart sessionEnd assignedJudges"
                )
                .populate("venue", "code name capacity")
                .session(session);

            const conflicts = new Map();

            // Identify the affected records (venue / judge / this
            // event's own confirmed entries) without exposing another
            // event's private roster: no participant names, emails or
            // other-event entry details are included.
            const addConflict = (otherEvent, conflictType, affectedRecord) => {
                const key = otherEvent._id.toString();

                if (!conflicts.has(key)) {
                    conflicts.set(key, {
                        eventId: otherEvent._id,
                        eventCode: otherEvent.code,
                        eventTitle: otherEvent.title,
                        festivalDay: otherEvent.festivalDay,
                        sessionStart: otherEvent.sessionStart,
                        sessionEnd: otherEvent.sessionEnd,
                        conflictTypes: [],
                        affectedRecords: []
                    });
                }

                const conflict = conflicts.get(key);

                if (!conflict.conflictTypes.includes(conflictType)) {
                    conflict.conflictTypes.push(conflictType);
                }

                if (affectedRecord) {
                    const alreadyListed = conflict.affectedRecords.some(
                        record =>
                            JSON.stringify(record) ===
                            JSON.stringify(affectedRecord)
                    );
                    if (!alreadyListed) {
                        conflict.affectedRecords.push(affectedRecord);
                    }
                }
            };

            // Check venue conflicts.
            for (const otherEvent of overlappingEvents) {
                const otherVenueId = otherEvent.venue?._id || otherEvent.venue;
                if (
                    otherVenueId &&
                    otherVenueId.toString() === venue._id.toString()
                ) {
                    addConflict(otherEvent, "Venue", {
                        type: "Venue",
                        venue: {
                            id: venue._id,
                            code: venue.code,
                            name: venue.name,
                            capacity: venue.capacity
                        }
                    });
                }
            }

            // Check judge conflicts.
            const selectedJudgeIds = assignedJudges.map(
                judge => judge._id.toString()
            );

            if (selectedJudgeIds.length > 0) {
                for (const otherEvent of overlappingEvents) {
                    const otherJudgeIds = (
                        otherEvent.assignedJudges || []
                    ).map(id => id.toString());

                    for (const judge of assignedJudges) {
                        if (otherJudgeIds.includes(judge._id.toString())) {
                            addConflict(otherEvent, "Judge", {
                                type: "Judge",
                                judge: { id: judge._id, name: judge.name }
                            });
                        }
                    }
                }
            }

            // Get all confirmed registrations for the event being scheduled.
            const confirmedRegistrations =
                await EventRegistration.find({
                    event: event._id,
                    status: "Confirmed"
                }).session(session);

            // Collect all participants, including team members, and
            // remember which of this event's own entries each belongs
            // to so conflicts can name the affected own entries.
            const participantIds = new Set();
            const ownEntryIdsByParticipant = new Map();

            const rememberParticipant = (participantId, entryId) => {
                if (!participantId) return;
                const key = participantId.toString();
                participantIds.add(key);
                if (!ownEntryIdsByParticipant.has(key)) {
                    ownEntryIdsByParticipant.set(key, new Set());
                }
                ownEntryIdsByParticipant.get(key).add(entryId.toString());
            };

            for (const registration of confirmedRegistrations) {
                rememberParticipant(registration.participant, registration._id);
                rememberParticipant(registration.captain, registration._id);
                for (const member of registration.members || []) {
                    rememberParticipant(member.participant, registration._id);
                }
            }

            // Check participant conflicts in other scheduled events.
            if (participantIds.size > 0) {

                const otherEventIds = overlappingEvents.map(
                    otherEvent => otherEvent._id
                );

                const conflictingRegistrations =
                    await EventRegistration.find({
                        event: { $in: otherEventIds },
                        status: "Confirmed",
                        $or: [
                            {
                                participant: {
                                    $in: [...participantIds]
                                }
                            },
                            {
                                "members.participant": {
                                    $in: [...participantIds]
                                }
                            },
                            {
                                captain: {
                                    $in: [...participantIds]
                                }
                            }
                        ]
                    })
                        // Participant ids are read only to map the clash
                        // back to this event's own entries; they are
                        // never returned to the organizer.
                        .select("event participant captain members.participant")
                        .session(session);

                const ownEntriesByOtherEvent = new Map();

                for (const registration of conflictingRegistrations) {
                    const otherIds = new Set();
                    if (registration.participant) {
                        otherIds.add(registration.participant.toString());
                    }
                    if (registration.captain) {
                        otherIds.add(registration.captain.toString());
                    }
                    for (const member of registration.members || []) {
                        if (member.participant) {
                            otherIds.add(member.participant.toString());
                        }
                    }

                    const ownEntryIds = new Set();
                    for (const participantId of otherIds) {
                        for (const entryId of
                            ownEntryIdsByParticipant.get(participantId) || []) {
                            ownEntryIds.add(entryId);
                        }
                    }

                    if (ownEntryIds.size > 0) {
                        const key = registration.event.toString();
                        if (!ownEntriesByOtherEvent.has(key)) {
                            ownEntriesByOtherEvent.set(key, new Set());
                        }
                        for (const entryId of ownEntryIds) {
                            ownEntriesByOtherEvent.get(key).add(entryId);
                        }
                    }
                }

                for (const otherEvent of overlappingEvents) {
                    const ownEntryIds =
                        ownEntriesByOtherEvent.get(otherEvent._id.toString());
                    if (ownEntryIds?.size > 0) {
                        addConflict(otherEvent, "Participant", {
                            type: "Participant",
                            // This event's own confirmed entries that
                            // clash; the other event's roster stays private.
                            entryIds: [...ownEntryIds],
                            affectedEntryCount: ownEntryIds.size
                        });
                    }
                }
            }

            // Reject the operation if any conflict exists.
            if (conflicts.size > 0) {
                const error = createError(
                    "The requested schedule conflicts with existing allocations.",
                    409
                );

                error.conflicts = [...conflicts.values()];
                const currentVenue = event.venue
                    ? await Venue.findById(event.venue).session(session)
                    : null;
                error.currentSchedule =
                    currentScheduleSummary(event, currentVenue);

                throw error;
            }

            // Resubmitting the identical allocation is a no-op: the
            // version does not advance and no duplicate notifications
            // are sent. (A retry carrying an obsolete version was
            // already rejected above.)
            const sameJudgeSet =
                (event.assignedJudges || []).length === assignedJudges.length &&
                (event.assignedJudges || []).every(id =>
                    selectedJudgeIds.includes(id.toString())
                );

            const isIdenticalAllocation =
                isRescheduling &&
                event.festivalDay === festivalDay &&
                event.venue?.toString() === venue._id.toString() &&
                event.sessionStart?.getTime() === newSessionStart.getTime() &&
                event.sessionEnd?.getTime() === newSessionEnd.getTime() &&
                sameJudgeSet;

            if (isIdenticalAllocation) {
                responseData = {
                    ...currentScheduleSummary(event, venue),
                    venue: {
                        id: venue._id,
                        code: venue.code,
                        name: venue.name,
                        capacity: venue.capacity
                    },
                    assignedJudges: assignedJudges.map(judge => ({
                        id: judge._id,
                        name: judge.name
                    })),
                    notifiedParticipants: 0,
                    unchanged: true
                };
                return;
            }

            // Allocation snapshot for the audit trail: venue, day,
            // session and judge panel only, never any roster.
            const allocationSnapshot = ({
                scheduled,
                day,
                venueDoc,
                start,
                end,
                judgeIdsSnapshot,
                version
            }) => ({
                isScheduled: scheduled,
                festivalDay: day,
                venueId: venueDoc ? venueDoc._id : null,
                venueCode: venueDoc ? venueDoc.code : null,
                venueName: venueDoc ? venueDoc.name : null,
                sessionStart: start,
                sessionEnd: end,
                judgeIds: judgeIdsSnapshot,
                judgeCount: judgeIdsSnapshot.length,
                scheduleVersion: version
            });

            const previousVenue = isRescheduling && event.venue
                ? await Venue.findById(event.venue).session(session)
                : null;

            const beforeAllocation = allocationSnapshot({
                scheduled: isRescheduling,
                day: isRescheduling ? event.festivalDay : null,
                venueDoc: previousVenue,
                start: isRescheduling ? event.sessionStart : null,
                end: isRescheduling ? event.sessionEnd : null,
                judgeIdsSnapshot: isRescheduling
                    ? (event.assignedJudges || []).map(id => id.toString())
                    : [],
                version: event.scheduleVersion
            });

            // Preserve the old allocation for notification history.
            const previousSchedule = isRescheduling
                ? {
                    festivalDay: event.festivalDay,
                    venue: event.venue,
                    sessionStart: event.sessionStart,
                    sessionEnd: event.sessionEnd
                }
                : null;

            // Apply the new allocation.
            event.festivalDay = festivalDay;
            event.venue = venue._id;
            event.sessionStart = newSessionStart;
            event.sessionEnd = newSessionEnd;
            event.isScheduled = true;

            event.assignedJudges = assignedJudges.map(
                judge => judge._id
            );

            event.scheduleVersion += 1;

            await event.save({ session });

            // First allocation and every genuine move are auditable;
            // the identical-allocation no-op returned above, so a
            // retry never duplicates this record.
            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name,
                    action: isRescheduling
                        ? "EventAllocationMoved"
                        : "EventAllocated",
                    entityType: "Event",
                    entity: event._id,
                    event: event._id,
                    occurredAt: festival.festivalClock,
                    before: beforeAllocation,
                    after: allocationSnapshot({
                        scheduled: true,
                        day: event.festivalDay,
                        venueDoc: venue,
                        start: event.sessionStart,
                        end: event.sessionEnd,
                        judgeIdsSnapshot: selectedJudgeIds,
                        version: event.scheduleVersion
                    }),
                    details: {
                        eventCode: event.code,
                        format: event.format,
                        requiredVenueSeats: requiredSeats
                    }
                }],
                { session }
            );

            // Notify all members of confirmed registrations.
            const notifications = [];

            for (const registration of confirmedRegistrations) {
                const recipients = new Set();

                if (registration.participant) {
                    recipients.add(
                        registration.participant.toString()
                    );
                }

                if (registration.captain) {
                    recipients.add(
                        registration.captain.toString()
                    );
                }

                for (const member of registration.members || []) {
                    if (member.participant) {
                        recipients.add(
                            member.participant.toString()
                        );
                    }
                }

                for (const recipientId of recipients) {
                    notifications.push({
                        recipient: recipientId,
                        actor: req.user._id,
                        event: event._id,
                        entry: registration._id,
                        eventCode: event.code,
                        teamName: registration.teamName,
                        action: isRescheduling
                            ? "EventRescheduled"
                            : "EventScheduled",
                        title: isRescheduling
                            ? "Event schedule updated"
                            : "Event scheduled",
                        message: isRescheduling
                            ? `${event.title} has been rescheduled. Please check your updated session details.`
                            : `${event.title} has been scheduled. Please check your session details.`,
                        details: {
                            festivalDay,
                            venueCode: venue.code,
                            venueName: venue.name,
                            sessionStart: newSessionStart,
                            sessionEnd: newSessionEnd,
                            previousSchedule,
                            scheduleVersion: event.scheduleVersion
                        },
                        occurredAt: festival.festivalClock,
                        notificationKey:
                            `${event._id}:${event.scheduleVersion}:${registration._id}:${recipientId}`
                    });
                }
            }

            if (notifications.length > 0) {
                await Notification.insertMany(
                    notifications,
                    { session }
                );
            }
            // Waiting entries for this event before settlement, so any
            // promoted by this allocation/move also receive the
            // schedule notification (not only EntryPromoted).
            const waitingBefore = await EventRegistration.find({
                event: event._id,
                status: "Waiting"
            }).select("_id").session(session);

            await settleWaitingLists(festival.festivalClock, session);

            let promotedNotifications = 0;

            if (waitingBefore.length > 0) {
                const promoted = await EventRegistration.find({
                    _id: { $in: waitingBefore.map(entry => entry._id) },
                    status: "Confirmed"
                }).session(session);

                const promotedDocs = [];

                for (const registration of promoted) {
                    const recipients = new Set();
                    if (registration.participant) {
                        recipients.add(registration.participant.toString());
                    }
                    if (registration.captain) {
                        recipients.add(registration.captain.toString());
                    }
                    for (const member of registration.members || []) {
                        if (member.participant) {
                            recipients.add(member.participant.toString());
                        }
                    }
                    for (const recipientId of recipients) {
                        promotedDocs.push({
                            recipient: recipientId,
                            actor: req.user._id,
                            event: event._id,
                            entry: registration._id,
                            eventCode: event.code,
                            teamName: registration.teamName,
                            action: isRescheduling
                                ? "EventRescheduled"
                                : "EventScheduled",
                            title: isRescheduling
                                ? "Event schedule updated"
                                : "Event scheduled",
                            message: isRescheduling
                                ? `${event.title} has been rescheduled. Please check your updated session details.`
                                : `${event.title} has been scheduled. Please check your session details.`,
                            details: {
                                festivalDay,
                                venueCode: venue.code,
                                venueName: venue.name,
                                sessionStart: newSessionStart,
                                sessionEnd: newSessionEnd,
                                previousSchedule,
                                scheduleVersion: event.scheduleVersion,
                                promotedFromWaitingList: true
                            },
                            occurredAt: festival.festivalClock,
                            notificationKey:
                                `${event._id}:${event.scheduleVersion}:${registration._id}:${recipientId}`
                        });
                    }
                }

                if (promotedDocs.length > 0) {
                    await Notification.insertMany(promotedDocs, { session });
                    promotedNotifications = promotedDocs.length;
                }
            }

            // Allocations are tied to the festival dates; lock them.
            if (!festival.datesLocked) {
                festival.datesLocked = true;
                await festival.save({ session });
            }

            responseData = {
                eventId: event._id,
                eventCode: event.code,
                eventTitle: event.title,
                festivalDay: event.festivalDay,
                venue: {
                    id: venue._id,
                    code: venue.code,
                    name: venue.name,
                    capacity: venue.capacity
                },
                sessionStart: event.sessionStart,
                sessionEnd: event.sessionEnd,
                assignedJudges: assignedJudges.map(judge => ({
                    id: judge._id,
                    name: judge.name
                })),
                scheduleVersion: event.scheduleVersion,
                isScheduled: event.isScheduled,
                requiredVenueSeats: requiredSeats,
                capacity: event.capacity,
                notifiedParticipants:
                    notifications.length + promotedNotifications,
                unchanged: false
            };
        });

        return res.status(200).json({
            success: true,
            message: responseData?.unchanged
                ? "Event schedule is unchanged."
                : "Event scheduled successfully.",
            schedule: responseData
        });

    } catch (error) {
        console.error("Schedule event error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to schedule event.",
            ...(error.conflicts
                ? { conflicts: error.conflicts }
                : {}),
            ...(error.currentSchedule
                ? { currentSchedule: error.currentSchedule }
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default scheduleEvent;
