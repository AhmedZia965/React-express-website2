import mongoose from "mongoose";

import Appeal from "../../models/Appeal.js";
import AuditLog from "../../models/AuditLog.js";
import {
    idString,
    lockFestivalForEvaluation
} from "../../utils/evaluations.js";
import {
    appealDto,
    appealWindowDto,
    appealWindowEndsAt,
    createAppealError,
    loadRegistrationAppealContext,
    parseCriterion,
    parseGrounds,
    sendAppealError
} from "../../utils/appeals.js";

// Submits the recorded captain's single appeal against one criterion
// average of their team's current published ranking, inside the
// 24-hour window from first publication (festival time, serialized
// through the festival lock). An identical retry by the same recorded
// captain replays the existing appeal even after the window closes or
// a ruling is recorded; any different second appeal is refused.
const submitAppeal = async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.registrationId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid registration ID.",
            code: "INVALID_REGISTRATION_ID"
        });
    }

    const session = await mongoose.startSession();
    try {
        let outcome;
        await session.withTransaction(async () => {
            const festivalTime = await lockFestivalForEvaluation(session);
            const context = await loadRegistrationAppealContext(
                req.params.registrationId,
                req.user._id,
                session
            );
            if (!context || !context.isMember) {
                throw createAppealError(
                    "Registration not found.",
                    404,
                    "NOT_FOUND"
                );
            }

            const criterion = parseCriterion(req.body?.criterion);
            const grounds = parseGrounds(req.body?.grounds);
            const callerId = idString(req.user._id);

            if (context.appeal) {
                const existing = context.appeal;
                const identical =
                    idString(existing.appellant) === callerId &&
                    existing.criterion === criterion &&
                    existing.grounds === grounds;
                if (identical) {
                    outcome = {
                        status: 200,
                        idempotentReplay: true,
                        appeal: appealDto(existing, {
                            current: context.current
                        })
                    };
                    return;
                }
                if (
                    idString(existing.appellant) !== callerId &&
                    !context.isRecordedCaptain
                ) {
                    throw createAppealError(
                        "Only the recorded captain can submit an appeal for this team.",
                        403,
                        "NOT_RECORDED_CAPTAIN"
                    );
                }
                throw createAppealError(
                    "An appeal has already been submitted for this team.",
                    409,
                    "APPEAL_ALREADY_SUBMITTED"
                );
            }

            if (!context.isRecordedCaptain) {
                throw createAppealError(
                    "Only the recorded captain can submit an appeal for this team.",
                    403,
                    "NOT_RECORDED_CAPTAIN"
                );
            }
            if (!context.current) {
                throw createAppealError(
                    "Results have not been published yet, so the appeal window has not opened.",
                    409,
                    "APPEAL_WINDOW_NOT_OPEN",
                    {
                        appealWindow: appealWindowDto(
                            null,
                            null,
                            festivalTime
                        )
                    }
                );
            }
            if (!context.rankedRow) {
                throw createAppealError(
                    "Only a ranked team can appeal its published result.",
                    409,
                    "NOT_RANKED"
                );
            }

            const firstPublishedAt = context.current.firstPublishedAt;
            const windowEndsAt = appealWindowEndsAt(firstPublishedAt);
            const appealWindow = appealWindowDto(
                firstPublishedAt,
                windowEndsAt,
                festivalTime
            );
            if (festivalTime.getTime() < new Date(firstPublishedAt).getTime()) {
                throw createAppealError(
                    "The appeal window has not opened yet.",
                    409,
                    "APPEAL_WINDOW_NOT_OPEN",
                    { appealWindow }
                );
            }
            if (festivalTime.getTime() >= windowEndsAt.getTime()) {
                throw createAppealError(
                    "The 24-hour appeal window has closed.",
                    409,
                    "APPEAL_WINDOW_CLOSED",
                    { appealWindow }
                );
            }

            const [appeal] = await Appeal.create(
                [
                    {
                        event: context.current.event,
                        eventCode: context.current.eventCode,
                        eventTitle: context.current.eventTitle,
                        registration: context.registration._id,
                        teamName:
                            context.rankedRow.teamName ||
                            context.registration.teamName ||
                            null,
                        appellant: req.user._id,
                        members: [...(context.rankedRow.members || [])],
                        criterion,
                        grounds,
                        challengedResultVersion: context.current.version,
                        firstPublishedAt,
                        appealWindowEndsAt: windowEndsAt,
                        submittedAt: festivalTime,
                        status: "Pending",
                        ruling: null,
                        rulingHistory: []
                    }
                ],
                { session, ordered: true }
            );

            await AuditLog.create(
                [
                    {
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: req.user.name,
                        action: "AppealSubmitted",
                        entityType: "Appeal",
                        entity: appeal._id,
                        event: appeal.event,
                        occurredAt: festivalTime,
                        before: null,
                        after: {
                            status: "Pending",
                            criterion,
                            challengedResultVersion:
                                appeal.challengedResultVersion
                        },
                        details: {
                            criterion,
                            challengedResultVersion:
                                appeal.challengedResultVersion,
                            firstPublishedAt,
                            appealWindowEndsAt: windowEndsAt
                        }
                    }
                ],
                { session, ordered: true }
            );

            outcome = {
                status: 201,
                idempotentReplay: false,
                appeal: appealDto(appeal, { current: context.current })
            };
        });

        return res.status(outcome.status).json({
            success: true,
            idempotentReplay: outcome.idempotentReplay,
            appeal: outcome.appeal
        });
    } catch (error) {
        return sendAppealError(res, error, "Failed to submit appeal.");
    } finally {
        await session.endSession();
    }
};

export default submitAppeal;
