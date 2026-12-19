
import Event from "../models/Event.js";
import EventRegistration from "../models/EventRegistration.js";
import Notification from "../models/Notification.js";
import AuditLog from "../models/AuditLog.js";

import checkParticipantScheduleConflicts from "./checkParticipantScheduleConflicts.js";
import createInvoiceForConfirmedEntry from "./createInvoiceForConfirmedEntry.js";
import { compareWaitingEntries } from "./waitingQueue.js";
import {
    countConfirmedEntries,
    MAXIMUM_CONFIRMED_ENTRIES
} from "./confirmedAllowance.js";

const settleWaitingLists = async (festivalClock, session) => {
    try {
        const events = await Event.find({
            isPublished: true,
            isCancelled: false,
            openingTime: { $lte: festivalClock },
            closingTime: { $gt: festivalClock }
        })
            .sort({ closingTime: -1, code: 1 })
            .session(session);

        const results = [];

        for (const event of events) {

            // Lock this event before checking its vacancies or waiting list.
            const lockedEvent = await Event.findOneAndUpdate(
                {
                    _id: event._id,
                    isPublished: true,
                    isCancelled: false,
                    openingTime: { $lte: festivalClock },
                    closingTime: { $gt: festivalClock }
                },
                { $inc: { registrationVersion: 1 } },
                {
                    new: true,
                    session
                }
            );

            if (!lockedEvent) {
                continue;
            }

            const occupiedPlaces = await EventRegistration.countDocuments({
                event: lockedEvent._id,
                status: "Confirmed"
            }).session(session);

            let vacancies = lockedEvent.capacity - occupiedPlaces;

            if (vacancies <= 0) {
                continue;
            }

            const waitingEntries = await EventRegistration.find({
                event: lockedEvent._id,
                status: "Waiting"
            }).session(session);

            // Division priority B > A > C, then submission time,
            // then submission sequence (shared with the participant
            // schedule's queue positions).
            waitingEntries.sort(compareWaitingEntries);

            for (const entry of waitingEntries) {
                if (vacancies <= 0) {
                    break;
                }

                const memberIds = entry.entryType === "Team"
                    ? entry.members.map(member =>
                        member.participant.toString()
                    )
                    : entry.participant
                        ? [entry.participant.toString()]
                        : [];

                const uniqueMemberIds = [...new Set(memberIds)];

                if (
                    uniqueMemberIds.length === 0 ||
                    uniqueMemberIds.length !== memberIds.length
                ) {
                    continue;
                }

                // A participant cannot have another active entry
                // in the same event.
                const duplicateEntry = await EventRegistration.findOne({
                    _id: { $ne: entry._id },
                    event: lockedEvent._id,
                    status: { $in: ["Draft", "Waiting", "Confirmed"] },
                    $or: [
                        {
                            participant: {
                                $in: uniqueMemberIds
                            }
                        },
                        {
                            "members.participant": {
                                $in: uniqueMemberIds
                            }
                        }
                    ]
                }).session(session);

                if (duplicateEntry) {
                    continue;
                }

                // Check each member's confirmed festival entries.
                // Blocked entries remain on the waiting list.
                let eligible = true;

                for (const memberId of uniqueMemberIds) {
                    // Counted inside this transaction, so promotions
                    // made moments ago in this settlement already
                    // consume allowance (sequential awards).
                    const confirmedCount =
                        await countConfirmedEntries(memberId, session);

                    if (confirmedCount >= MAXIMUM_CONFIRMED_ENTRIES) {
                        eligible = false;
                        break;
                    }
                }

                if (!eligible) {
                    continue;
                }

                // A scheduled event cannot be confirmed if any member
                // has another confirmed session at the same time.
                const scheduleConflicts =
                    await checkParticipantScheduleConflicts(
                        lockedEvent,
                        uniqueMemberIds,
                        session
                    );

                if (scheduleConflicts.length > 0) {
                    continue;
                }

                entry.status = "Confirmed";
                entry.confirmedAt = new Date(festivalClock);

                if (entry.entryType === "Team") {
                    entry.rosterLocked = true;
                }

                await entry.save({ session });

                // Create the invoice using the actual promotion time.
                await createInvoiceForConfirmedEntry(
                    entry,
                    lockedEvent,
                    entry.confirmedAt,
                    session
                );

                const notifications = uniqueMemberIds.map(memberId => ({
                    recipient: memberId,
                    event: lockedEvent._id,
                    entry: entry._id,
                    eventCode: lockedEvent.code,
                    teamName: entry.teamName,
                    action: "EntryPromoted",
                    title: "Waiting list promotion",
                    message: entry.entryType === "Team"
                        ? `Your team ${entry.teamName} has been promoted and confirmed for ${lockedEvent.title}.`
                        : `Your registration has been promoted and confirmed for ${lockedEvent.title}.`,
                    occurredAt: new Date(festivalClock),
                    notificationKey:
                        `${entry._id}:EntryPromoted:${memberId}`
                }));

                if (notifications.length > 0) {
                    await Notification.create(notifications, { session, ordered: true });
                }

                // Automated allocation is auditable as System.
                await AuditLog.create(
                    [{
                        actorType: "System",
                        actor: null,
                        actorLabel: "System",
                        action: "EntryPromotedBySettlement",
                        entityType: "EventRegistration",
                        entity: entry._id,
                        event: lockedEvent._id,
                        occurredAt: new Date(festivalClock),
                        before: { status: "Waiting" },
                        after: {
                            status: entry.status,
                            confirmedAt: entry.confirmedAt
                        },
                        details: {
                            eventCode: lockedEvent.code,
                            division: entry.submissionDivision || null,
                            submissionSequence: entry.submissionSequence
                        }
                    }],
                    { session }
                );

                vacancies--;

                results.push({
                    entryId: entry._id,
                    eventCode: lockedEvent.code,
                    status: entry.status
                });
            }
        }

        return {
            promotedCount: results.length,
            promotedEntries: results
        };

    } catch (error) {
        console.error("Settle waiting lists error:", error);
        throw error;
    }
};

export default settleWaitingLists;
