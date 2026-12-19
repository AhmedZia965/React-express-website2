import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Evaluation from "../../models/Evaluation.js";
import CompetitionResult from "../../models/CompetitionResult.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";
import {
    idString,
    lockFestivalForEvaluation
} from "../../utils/evaluations.js";
import {
    assessResultsReadiness,
    buildPublicationSnapshot,
    createResultsError,
    currentResult,
    loadResultsContext,
    publicResultDto,
    resultsStateDto,
    sendResultsError
} from "../../utils/results.js";

// Publishes version 1 of a competition's results: exact rankings from
// the three judges' submitted scores, excluded teams with their reason,
// evaluations locked, every qualified team member notified once.
// Serialized with evaluation writes through the festival lock, so a
// repeat or simultaneous publish returns the existing publication
// instead of creating a duplicate version.
const publishCompetitionResults = async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "A valid event ID is required.",
            code: "INVALID_EVENT_ID"
        });
    }

    const session = await mongoose.startSession();
    try {
        let outcome;
        await session.withTransaction(async () => {
            const festivalTime = await lockFestivalForEvaluation(session);

            const event = await Event.findOne({
                _id: req.params.id,
                organizer: req.user._id
            }).session(session);
            if (!event) {
                throw createResultsError(
                    "Event not found or you do not own this event.",
                    404,
                    "NOT_FOUND"
                );
            }

            const context = await loadResultsContext(event, session);
            const existing = currentResult(context.versions);
            if (existing) {
                outcome = {
                    status: 200,
                    idempotentReplay: true,
                    result: publicResultDto(existing, context.versions),
                    results: resultsStateDto(event, context)
                };
                return;
            }

            const readiness = assessResultsReadiness({
                event,
                attendance: context.attendance,
                evaluations: context.evaluations
            });
            if (!readiness.ready) {
                const error = createResultsError(
                    readiness.blockers[0].message,
                    409,
                    readiness.blockers[0].code
                );
                error.blockers = readiness.blockers;
                error.readiness = readiness;
                error.results = resultsStateDto(event, context);
                throw error;
            }

            const snapshot = buildPublicationSnapshot({
                event,
                attendance: context.attendance,
                evaluations: context.evaluations,
                registrations: context.registrations
            });

            const [published] = await CompetitionResult.create(
                [
                    {
                        event: event._id,
                        eventCode: event.code,
                        eventTitle: event.title,
                        version: 1,
                        firstPublishedAt: festivalTime,
                        publishedAt: festivalTime,
                        publishedBy: req.user._id,
                        source: "Initial",
                        appeal: null,
                        rankings: snapshot.rankings,
                        excludedTeams: snapshot.excludedTeams
                    }
                ],
                { session, ordered: true }
            );

            // Publication locks every evaluation for the competition;
            // drafts and revisions are refused from here on.
            await Evaluation.updateMany(
                { event: event._id },
                { $set: { isLocked: true, lockedAt: festivalTime } },
                { session }
            );

            // Every member of a qualified team is notified exactly once.
            const notified = new Set();
            const notifications = [];
            for (const row of snapshot.rankings) {
                for (const member of row.members) {
                    const recipientId = idString(member);
                    if (!recipientId || notified.has(recipientId)) continue;
                    notified.add(recipientId);
                    notifications.push({
                        recipient: member,
                        actor: req.user._id,
                        event: event._id,
                        entry: row.registration,
                        eventCode: event.code,
                        teamName: row.teamName,
                        action: "ResultsPublished",
                        title: "Competition results published",
                        message: `Results for ${event.title} (${event.code}) have been published.`,
                        details: { version: 1 },
                        occurredAt: festivalTime,
                        notificationKey: `results-published:${idString(event)}:v1:${recipientId}`
                    });
                }
            }
            if (notifications.length > 0) {
                await Notification.create(notifications, {
                    session,
                    ordered: true
                });
            }

            // Audit the publication and version only — never scores.
            await AuditLog.create(
                [
                    {
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: req.user.name,
                        action: "CompetitionResultsPublished",
                        entityType: "CompetitionResult",
                        entity: published._id,
                        event: event._id,
                        occurredAt: festivalTime,
                        before: {
                            resultsPublished: false,
                            currentVersion: null
                        },
                        after: {
                            resultsPublished: true,
                            currentVersion: 1,
                            version: 1
                        },
                        details: {
                            version: 1,
                            source: "Initial",
                            rankedTeamCount: snapshot.rankings.length,
                            excludedTeamCount:
                                snapshot.excludedTeams.length
                        }
                    }
                ],
                { session, ordered: true }
            );

            const versions = [published];
            outcome = {
                status: 201,
                idempotentReplay: false,
                result: publicResultDto(published, versions),
                results: resultsStateDto(event, { ...context, versions })
            };
        });

        return res.status(outcome.status).json({
            success: true,
            idempotentReplay: outcome.idempotentReplay,
            result: outcome.result,
            results: outcome.results
        });
    } catch (error) {
        return sendResultsError(
            res,
            error,
            "Failed to publish competition results."
        );
    } finally {
        await session.endSession();
    }
};

export default publishCompetitionResults;
