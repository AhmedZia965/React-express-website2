
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import Venue from "../../models/Venue.js";
import User from "../../models/User.js";
import EventRegistration from "../../models/EventRegistration.js";
import Notification from "../../models/Notification.js";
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

const scheduleEvent = async (req, res) => {
    const session = await mongoose.startSession();

    try {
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

            // Reject outdated schedule requests.
            if (
                event.scheduleVersion !== expectedScheduleVersion
            ) {
                throw createError(
                    "This event's schedule has changed. Refresh and try again.",
                    409
                );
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
            const requiredSeats = event.format === "Competition"
                ? event.capacity * 4
                : event.capacity;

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
                .session(session);

            const conflicts = new Map();

            const addConflict = (otherEvent, conflictType) => {
                const key = otherEvent._id.toString();

                if (!conflicts.has(key)) {
                    conflicts.set(key, {
                        eventId: otherEvent._id,
                        eventCode: otherEvent.code,
                        eventTitle: otherEvent.title,
                        festivalDay: otherEvent.festivalDay,
                        sessionStart: otherEvent.sessionStart,
                        sessionEnd: otherEvent.sessionEnd,
                        conflictTypes: []
                    });
                }

                const conflict = conflicts.get(key);

                if (!conflict.conflictTypes.includes(conflictType)) {
                    conflict.conflictTypes.push(conflictType);
                }
            };

            // Check venue conflicts.
            for (const otherEvent of overlappingEvents) {
                if (
                    otherEvent.venue &&
                    otherEvent.venue.toString() === venue._id.toString()
                ) {
                    addConflict(otherEvent, "Venue");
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

                    const hasJudgeConflict = otherJudgeIds.some(id =>
                        selectedJudgeIds.includes(id)
                    );

                    if (hasJudgeConflict) {
                        addConflict(otherEvent, "Judge");
                    }
                }
            }

            // Get all confirmed registrations for the event being scheduled.
            const confirmedRegistrations =
                await EventRegistration.find({
                    event: event._id,
                    status: "Confirmed"
                }).session(session);

            // Collect all participants, including team members.
            const participantIds = new Set();

            for (const registration of confirmedRegistrations) {
                if (registration.participant) {
                    participantIds.add(
                        registration.participant.toString()
                    );
                }

                if (registration.captain) {
                    participantIds.add(
                        registration.captain.toString()
                    );
                }

                for (const member of registration.members || []) {
                    if (member.participant) {
                        participantIds.add(
                            member.participant.toString()
                        );
                    }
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
                        .select("event")
                        .session(session);

                const conflictingEventIds = new Set(
                    conflictingRegistrations.map(registration =>
                        registration.event.toString()
                    )
                );

                for (const otherEvent of overlappingEvents) {
                    if (
                        conflictingEventIds.has(
                            otherEvent._id.toString()
                        )
                    ) {
                        addConflict(otherEvent, "Participant");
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

                throw error;
            }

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
    await settleWaitingLists(festival.festivalClock, session);
    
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
                notifiedParticipants: notifications.length
            };
        });

        return res.status(200).json({
            success: true,
            message: "Event scheduled successfully.",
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
                : {})
        });

    } finally {
        await session.endSession();
    }
};

export default scheduleEvent;
