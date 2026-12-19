
import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";
import EventRegistration from "../../models/EventRegistration.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";

import settleWaitingLists from "../../utils/settleWaitingLists.js";
import checkParticipantScheduleConflicts from "../../utils/checkParticipantScheduleConflicts.js";
import createInvoiceForConfirmedEntry from "../../utils/createInvoiceForConfirmedEntry.js";
import {
    countConfirmedEntries,
    MAXIMUM_CONFIRMED_ENTRIES
} from "../../utils/confirmedAllowance.js";

const registerForEvent = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { eventId } = req.body;

        if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
            return res.status(400).json({
                success: false,
                message: "A valid Event ID is required."
            });
        }

        let responseData;

        await session.withTransaction(async () => {

            // Lock the festival against simultaneous allowance changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw new Error("Festival has not been configured.");
            }

            // Lock the event against simultaneous registrations.
            const eventLock = await Event.updateOne(
                { _id: eventId },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (eventLock.matchedCount !== 1) {
                throw new Error("Event not found.");
            }

            const event = await Event.findById(eventId).session(session);

            if (!event || !event.isPublished) {
                throw new Error("Event not found.");
            }

            if (event.isCancelled) {
                throw new Error("This event has been cancelled and registration is closed.");
            }

            if (event.format !== "Workshop") {
                throw new Error(
                    "Individual registration is only available for workshops."
                );
            }

            // Identical retry after a lost response: return the
            // recorded registration, even if the window has since
            // closed, without repeating invoice/notification/audit.
            const priorRegistration = await EventRegistration.findOne({
                event: event._id,
                participant: req.user._id,
                entryType: "Individual",
                status: { $in: ["Waiting", "Confirmed"] }
            }).session(session);

            if (priorRegistration) {
                responseData = {
                    registrationId: priorRegistration._id,
                    eventCode: event.code,
                    eventTitle: event.title,
                    entryType: priorRegistration.entryType,
                    submissionDivision: priorRegistration.submissionDivision,
                    status: priorRegistration.status,
                    submittedAt: priorRegistration.submittedAt,
                    confirmedAt: priorRegistration.confirmedAt,
                    idempotentReplay: true
                };
                return;
            }

            const festival = await Festival.findOne().session(session);

            if (!festival) {
                throw new Error("Festival has not been configured.");
            }

            const currentTime = festival.festivalClock;

            if (currentTime < event.openingTime) {
                throw new Error("Registration has not opened yet.");
            }

            if (currentTime >= event.closingTime) {
                throw new Error("Registration is closed.");
            }

            // Prevent duplicate active registrations.
            const existingRegistration = await EventRegistration.findOne({
                event: event._id,
                participant: req.user._id,
                status: { $in: ["Draft", "Waiting", "Confirmed"] }
            }).session(session);

            if (existingRegistration) {
                throw new Error(
                    "You already have an active registration for this workshop."
                );
            }

            // An individual cannot also be part of a team in this event.
            const existingTeamEntry = await EventRegistration.findOne({
                event: event._id,
                entryType: "Team",
                status: { $in: ["Draft", "Waiting", "Confirmed"] },
                "members.participant": req.user._id
            }).session(session);

            if (existingTeamEntry) {
                throw new Error(
                    "You are already part of a team for this event."
                );
            }

            // Give existing eligible waiting entries priority.
            await settleWaitingLists(currentTime, session);

            const occupiedPlaces = await EventRegistration.countDocuments({
                event: event._id,
                status: "Confirmed"
            }).session(session);

            const hasVacancy = occupiedPlaces < event.capacity;

            // Only confirmed entries consume the five-entry allowance.
            if (hasVacancy) {
                const confirmedCount =
                    await countConfirmedEntries(req.user._id, session);

                if (confirmedCount >= MAXIMUM_CONFIRMED_ENTRIES) {
                    throw new Error(
                        "You have reached the maximum of 5 confirmed festival entries."
                    );
                }

                // Prevent confirmation if the participant has
                // another confirmed session at the same time.
                const scheduleConflicts =
                    await checkParticipantScheduleConflicts(
                        event,
                        [req.user._id],
                        session
                    );

                if (scheduleConflicts.length > 0) {
                    const conflictingEvents = scheduleConflicts
                        .map(conflict => conflict.eventCode)
                        .join(", ");

                    throw new Error(
                        `You cannot confirm this registration because you have an overlapping confirmed session: ${conflictingEvents}.`
                    );
                }
            }

            const submissionTime = new Date(currentTime);

            const updatedEvent = await Event.findByIdAndUpdate(
                event._id,
                { $inc: { submissionSequence: 1 } },
                { new: true, session }
            );

            const registration = new EventRegistration({
                event: event._id,
                entryType: "Individual",
                participant: req.user._id,
                submissionDivision: req.user.division,
                submissionSequence: updatedEvent.submissionSequence,
                registrationDate: submissionTime,
                submittedAt: submissionTime,
                status: hasVacancy ? "Confirmed" : "Waiting",
                confirmedAt: hasVacancy ? submissionTime : null,
                rosterLocked: false
            });

            await registration.save({ session });

            // Every immediately confirmed entry receives one invoice.
            if (registration.status === "Confirmed") {
                await createInvoiceForConfirmedEntry(
                    registration,
                    event,
                    registration.confirmedAt,
                    session
                );
            }

            const isConfirmed = registration.status === "Confirmed";

            // Direct submission outcome, audited once on creation;
            // duplicate active registrations were rejected above.
            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: req.user.name,
                    action: isConfirmed
                        ? "EntryConfirmed"
                        : "EntryWaitingListed",
                    entityType: "EventRegistration",
                    entity: registration._id,
                    event: event._id,
                    occurredAt: submissionTime,
                    before: null,
                    after: {
                        status: registration.status,
                        entryType: registration.entryType,
                        teamName: registration.teamName ?? null,
                        division: registration.submissionDivision,
                        submittedAt: registration.submittedAt,
                        confirmedAt: registration.confirmedAt
                    },
                    details: {
                        eventCode: event.code,
                        submissionSequence:
                            registration.submissionSequence
                    }
                }],
                { session }
            );

            await Notification.create(
                [{
                    recipient: req.user._id,
                    actor: req.user._id,
                    event: event._id,
                    entry: registration._id,
                    eventCode: event.code,
                    action: isConfirmed
                        ? "EntryConfirmed"
                        : "EntryWaitlisted",
                    title: isConfirmed
                        ? "Workshop registration confirmed"
                        : "Added to waiting list",
                    message: isConfirmed
                        ? `Your registration for ${event.title} has been confirmed.`
                        : `You have been added to the waiting list for ${event.title}.`,
                    occurredAt: submissionTime,
                    notificationKey:
                        `${registration._id}:${registration.status}:${req.user._id}`
                }],
                { session }
            );

            responseData = {
                registrationId: registration._id,
                eventCode: event.code,
                eventTitle: event.title,
                entryType: registration.entryType,
                submissionDivision: registration.submissionDivision,
                status: registration.status,
                submittedAt: registration.submittedAt,
                confirmedAt: registration.confirmedAt
            };
        });

        return res.status(responseData.idempotentReplay ? 200 : 201).json({
            success: true,
            message: responseData.idempotentReplay
                ? "Your existing registration was returned."
                : responseData.status === "Confirmed"
                    ? "Successfully registered for the workshop."
                    : "The workshop is full. You have been added to the waiting list.",
            idempotentReplay: Boolean(responseData.idempotentReplay),
            registration: responseData
        });

    } catch (error) {
        console.error("Register for event error:", error);

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "You already have a registration for this event."
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to register for the event."
        });

    } finally {
        await session.endSession();
    }
};

export default registerForEvent;
