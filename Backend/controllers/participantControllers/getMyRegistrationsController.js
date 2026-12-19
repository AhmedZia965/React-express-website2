import EventRegistration from "../../models/EventRegistration.js";

import { queuePositionsByEntryId } from "../../utils/waitingQueue.js";
import {
    countConfirmedEntries,
    MAXIMUM_CONFIRMED_ENTRIES
} from "../../utils/confirmedAllowance.js";
import { loadMyAttendanceOutcomes } from "./getMyAttendanceController.js";

// "HH:MM" in Pakistan time, or null when there is no session time.
const pktTime = (value) => {
    if (!value) {
        return null;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Karachi",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).format(date);
};

const scheduleCategoryOf = (registration) => {
    const event = registration.event;

    // A cancelled event is never a live commitment, whatever the
    // entry's stored status (cancellation normally withdraws it).
    if (event?.isCancelled) {
        return "cancelled";
    }

    if (registration.status === "Confirmed") {
        return event?.isScheduled && event?.sessionStart
            ? "confirmed-session"
            : "unscheduled-commitment";
    }

    if (registration.status === "Waiting") {
        return "waiting";
    }

    return "other";
};

const bySessionThenDayThenCode = (a, b) =>
    new Date(a.event.sessionStart) - new Date(b.event.sessionStart) ||
    (a.event.festivalDay ?? 99) - (b.event.festivalDay ?? 99) ||
    String(a.event.code || "").localeCompare(String(b.event.code || ""));

const byClosingThenCode = (a, b) =>
    new Date(a.event?.closingTime || 0) -
        new Date(b.event?.closingTime || 0) ||
    String(a.event?.code || "").localeCompare(String(b.event?.code || ""));

const getMyRegistrations = async (req, res) => {
    try {
        const registrations = await EventRegistration.find({
            $or: [
                { participant: req.user._id },
                { "members.participant": req.user._id },
                { originalCaptain: req.user._id },
                { "originalMembers.participant": req.user._id }
            ]
        })
            .populate({
                path: "event",
                select: "code title description format capacity fee openingTime closingTime isPublished isCancelled cancelledAt festivalDay venue sessionStart sessionEnd isScheduled",
                populate: {
                    path: "venue",
                    select: "code name capacity"
                }
            })
            .populate(
                "participant",
                "name email division"
            )
            .populate(
                "captain",
                "name email division"
            )
            .populate(
                "members.participant",
                "name email division"
            )
            .populate(
                "originalCaptain",
                "name email division"
            )
            .populate(
                "originalMembers.participant",
                "name email division"
            )
            .sort({ submittedAt: -1, registrationDate: -1 })
            .lean();

        // Queue positions need every waiting entry of the caller's
        // waiting events, ordered exactly as settlement orders them
        // (division B > A > C, submittedAt, submissionSequence).
        const waitingEventIds = [
            ...new Set(
                registrations
                    .filter(
                        (registration) =>
                            registration.status === "Waiting" &&
                            registration.event?._id
                    )
                    .map((registration) =>
                        registration.event._id.toString()
                    )
            )
        ];

        let queuePositions = new Map();

        if (waitingEventIds.length > 0) {
            const waitingEntries = await EventRegistration.find({
                event: { $in: waitingEventIds },
                status: "Waiting"
            })
                .select(
                    "event submissionDivision submittedAt submissionSequence createdAt"
                )
                .lean();

            queuePositions = queuePositionsByEntryId(waitingEntries);
        }

        const { byRegistrationId: attendanceByRegistrationId } =
            await loadMyAttendanceOutcomes(req.user._id);

        // Additive enrichment only: every original registration and
        // event field is preserved.
        const enriched = registrations.map((registration) => {
            const event = registration.event
                ? {
                      ...registration.event,
                      isCancelled: Boolean(registration.event.isCancelled),
                      scheduleStatus: registration.event.isCancelled
                          ? "Cancelled"
                          : registration.event.isScheduled
                            ? "Scheduled"
                            : "Unscheduled",
                      day: registration.event.festivalDay ?? null,
                      sessionStartTime: pktTime(
                          registration.event.sessionStart
                      ),
                      sessionEndTime: pktTime(
                          registration.event.sessionEnd
                      )
                  }
                : registration.event;

            const withEvent = { ...registration, event };

            return {
                ...withEvent,
                scheduleCategory: scheduleCategoryOf(withEvent),
                queuePosition:
                    registration.status === "Waiting"
                        ? queuePositions.get(registration._id.toString()) ??
                          null
                        : null,
                queueDivision: registration.submissionDivision ?? null,
                attendance:
                    attendanceByRegistrationId.get(
                        registration._id.toString()
                    ) || null
            };
        });

        // Only confirmed entries on live events consume the
        // five-entry allowance.
        const confirmedEntries = await countConfirmedEntries(req.user._id);

        const allowance = {
            maximum: MAXIMUM_CONFIRMED_ENTRIES,
            confirmed: confirmedEntries,
            remaining: Math.max(
                0,
                MAXIMUM_CONFIRMED_ENTRIES - confirmedEntries
            ),
            used: confirmedEntries,
            limit: MAXIMUM_CONFIRMED_ENTRIES
        };

        const inCategory = (category) =>
            enriched.filter(
                (registration) =>
                    registration.scheduleCategory === category
            );

        const schedule = {
            confirmedSessions: inCategory("confirmed-session").sort(
                bySessionThenDayThenCode
            ),
            unscheduledCommitments: inCategory(
                "unscheduled-commitment"
            ).sort(byClosingThenCode),
            waitingEntries: inCategory("waiting").sort(
                (a, b) =>
                    byClosingThenCode(a, b) ||
                    (a.queuePosition ?? 99) - (b.queuePosition ?? 99)
            ),
            // Drafts, withdrawn/expired entries and anything on a
            // cancelled event; never presented as commitments.
            otherEntries: enriched
                .filter((registration) =>
                    ["other", "cancelled"].includes(
                        registration.scheduleCategory
                    )
                )
                .sort(
                    (a, b) =>
                        new Date(b.submittedAt || b.createdAt || 0) -
                            new Date(a.submittedAt || a.createdAt || 0) ||
                        String(a.event?.code || "").localeCompare(
                            String(b.event?.code || "")
                        )
                ),
            allowance
        };

        return res.status(200).json({
            success: true,
            count: enriched.length,
            allowance,
            registrations: enriched,
            schedule
        });

    } catch (error) {
        console.error("Get my registrations error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your registrations."
        });
    }
};

export default getMyRegistrations;
