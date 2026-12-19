
import Event from "../../models/Event.js";
import EventRegistration from "../../models/EventRegistration.js";
import TeamInvitation from "../../models/TeamInvitation.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";
import settleWaitingLists from "../../utils/settleWaitingLists.js";

const processFestivalClock = async (oldClock, newClock, session) => {
    try {
        // Find every event whose closing time was crossed.
        const closedEvents = await Event.find({
            closingTime: {
                $gt: oldClock,
                $lte: newClock
            }
        }).session(session);

        let expiredInvitations = 0;
        let expiredEntries = 0;

        for (const event of closedEvents) {
            const eventClosingTime = event.closingTime;

            // Expire all outstanding invitations for this event.
            const pendingInvitations = await TeamInvitation.find({
                event: event._id,
                status: "Pending"
            }).session(session);

            for (const invitation of pendingInvitations) {
                const beforeStatus = invitation.status;
                invitation.status = "Expired";
                invitation.expiredAt = eventClosingTime;

                await invitation.save({ session });

                // Clock-driven expiry is a System action, timestamped
                // at the closing time that caused it. Only pending
                // invitations are selected, so a repeated clock
                // advance cannot duplicate this record.
                await AuditLog.create(
                    [{
                        actorType: "System",
                        actor: null,
                        actorLabel: "System",
                        action: "InvitationExpired",
                        entityType: "TeamInvitation",
                        entity: invitation._id,
                        event: event._id,
                        occurredAt: eventClosingTime,
                        before: { status: beforeStatus },
                        after: {
                            status: invitation.status,
                            expiredAt: invitation.expiredAt
                        },
                        details: {
                            eventCode: event.code,
                            teamName: invitation.teamName
                        }
                    }],
                    { session }
                );

                await Notification.create(
                    [{
                        recipient: invitation.recipient,
                        actor: null,
                        event: event._id,
                        entry: invitation.team,
                        invitation: invitation._id,
                        eventCode: event.code,
                        teamName: invitation.teamName,
                        action: "InvitationExpired",
                        title: "Team invitation expired",
                        message: `Your invitation to join ${invitation.teamName} expired because registration for ${event.title} closed.`,
                        occurredAt: eventClosingTime,
                        notificationKey: `${invitation._id}:InvitationExpired:${invitation.recipient}`
                    }],
                    { session }
                );

                expiredInvitations++;
            }

            // Expire all waiting-list entries for this event.
            const waitingEntries = await EventRegistration.find({
                event: event._id,
                status: "Waiting"
            }).session(session);

            for (const entry of waitingEntries) {
                const beforeStatus = entry.status;
                entry.status = "Expired";
                entry.expiredAt = eventClosingTime;

                // Unlock waiting team rosters.
                if (entry.entryType === "Team") {
                    entry.rosterLocked = false;
                }

                await entry.save({ session });

                await AuditLog.create(
                    [{
                        actorType: "System",
                        actor: null,
                        actorLabel: "System",
                        action: "WaitingListExpired",
                        entityType: "EventRegistration",
                        entity: entry._id,
                        event: event._id,
                        occurredAt: eventClosingTime,
                        before: { status: beforeStatus },
                        after: {
                            status: entry.status,
                            expiredAt: entry.expiredAt,
                            entryType: entry.entryType,
                            teamName: entry.teamName ?? null,
                            division: entry.submissionDivision ?? null
                        },
                        details: {
                            eventCode: event.code,
                            submissionSequence:
                                entry.submissionSequence ?? null
                        }
                    }],
                    { session }
                );

                const recipients = entry.entryType === "Team"
                    ? entry.members.map(member => member.participant)
                    : [entry.participant];

                const uniqueRecipients = [
                    ...new Map(
                        recipients.map(id => [id.toString(), id])
                    ).values()
                ];

                const notifications = uniqueRecipients.map(recipient => ({
                    recipient,
                    actor: null,
                    event: event._id,
                    entry: entry._id,
                    eventCode: event.code,
                    teamName: entry.teamName,
                    action: "WaitingListExpired",
                    title: "Waiting-list entry expired",
                    message: entry.entryType === "Team"
                        ? `Your team ${entry.teamName} was removed from the waiting list because registration for ${event.title} closed.`
                        : `Your waiting-list entry for ${event.title} has expired.`,
                    occurredAt: eventClosingTime,
                    notificationKey: `${entry._id}:WaitingListExpired:${recipient}`
                }));

                if (notifications.length > 0) {
                    await Notification.create(notifications, { session, ordered: true });
                }

                expiredEntries++;
            }
        }

        // Promote eligible waiting entries in events still open
        // at the new festival clock time.
        const settlementResult = await settleWaitingLists(
            newClock,
            session
        );

        return {
            processedEvents: closedEvents.length,
            expiredInvitations,
            expiredEntries,
            promotedEntries: settlementResult.promotedCount,
            promotedDetails: settlementResult.promotedEntries
        };

    } catch (error) {
        console.error("Process festival clock error:", error);
        throw error;
    }
};

export default processFestivalClock;
