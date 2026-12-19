
import Event from "../models/Event.js";
import EventRegistration from "../models/EventRegistration.js";
import Notification from "../models/Notification.js";

import checkParticipantScheduleConflicts from "./checkParticipantScheduleConflicts.js";
import createInvoiceForConfirmedEntry from "./createInvoiceForConfirmedEntry.js";

const divisionPriority = {
    B: 1,
    A: 2,
    C: 3
};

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
                { _id: event._id },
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

            // Division priority: B, A, C.
            // Within each division, earlier submissions come first.
            // Submission sequence resolves identical timestamps.
            waitingEntries.sort((a, b) => {
                const divisionA = divisionPriority[a.submissionDivision] || 4;
                const divisionB = divisionPriority[b.submissionDivision] || 4;

                if (divisionA !== divisionB) {
                    return divisionA - divisionB;
                }

                const timeA = new Date(
                    a.submittedAt || a.createdAt
                ).getTime();

                const timeB = new Date(
                    b.submittedAt || b.createdAt
                ).getTime();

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
            });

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
                    const confirmedCount =
                        await EventRegistration.countDocuments({
                            status: "Confirmed",
                            $or: [
                                { participant: memberId },
                                { "members.participant": memberId }
                            ]
                        }).session(session);

                    if (confirmedCount >= 5) {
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
                    await Notification.create(notifications, { session });
                }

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
