import mongoose from "mongoose";

import Appeal from "../../models/Appeal.js";
import AuditLog from "../../models/AuditLog.js";
import CompetitionResult from "../../models/CompetitionResult.js";
import Evaluation from "../../models/Evaluation.js";
import Notification from "../../models/Notification.js";
import User from "../../models/User.js";
import {
    idString,
    lockFestivalForEvaluation
} from "../../utils/evaluations.js";
import {
    appealDto,
    buildRevisedRankings,
    createAppealError,
    parseCertifiedScore,
    parseDecision,
    parseExpectedResultVersion,
    parseRulingReasons,
    plainExcludedTeams,
    rankingRowChange,
    sendAppealError
} from "../../utils/appeals.js";
import {
    currentResult,
    loadResultVersions,
    publicResultDto
} from "../../utils/results.js";

// Rules on a timely appeal. Serialized through the festival lock, so
// simultaneous rulings record exactly one decision: an identical retry
// replays it with no duplicate version, notifications or audit, and a
// different ruling is refused. The administrator must rule against
// the current published version (expectedResultVersion); a superseded
// expectation is refused so the appeal is re-reviewed against the
// ranking now in force. Acceptance certifies a replacement criterion
// average and publishes the next results version from the frozen
// evaluation snapshots; judge records stay locked and unchanged.
const ruleAppeal = async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.appealId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid appeal ID.",
            code: "INVALID_APPEAL_ID"
        });
    }

    let decision, reasons, certifiedScore, expectedResultVersion;
    try {
        decision = parseDecision(req.body?.decision);
        reasons = parseRulingReasons(req.body);
        certifiedScore = parseCertifiedScore(req.body, decision);
        expectedResultVersion = parseExpectedResultVersion(req.body);
    } catch (error) {
        return sendAppealError(res, error, "Failed to rule on appeal.");
    }

    const session = await mongoose.startSession();
    try {
        let outcome;
        await session.withTransaction(async () => {
            const festivalTime = await lockFestivalForEvaluation(session);

            const appeal = await Appeal.findById(
                req.params.appealId
            ).session(session);
            if (!appeal) {
                throw createAppealError(
                    "Appeal not found.",
                    404,
                    "APPEAL_NOT_FOUND"
                );
            }

            const versions = await loadResultVersions(
                appeal.event,
                session
            );
            const current = currentResult(versions);
            if (!current) {
                throw createAppealError(
                    "Results have not been published for this event.",
                    409,
                    "RESULTS_NOT_PUBLISHED",
                    { currentResultVersion: null }
                );
            }

            const appellant = await User.findById(appeal.appellant)
                .select("name email")
                .session(session);

            const dtoFor = (result) =>
                appealDto(appeal, {
                    appellant,
                    current: result,
                    admin: true
                });

            if (appeal.status !== "Pending") {
                const recorded = appeal.ruling;
                const identical =
                    recorded &&
                    recorded.decision === decision &&
                    recorded.reasons === reasons &&
                    (recorded.certifiedScore ?? null) === certifiedScore;
                if (
                    identical &&
                    (expectedResultVersion ===
                        recorded.reviewedResultVersion ||
                        expectedResultVersion === current.version)
                ) {
                    outcome = {
                        status: 200,
                        idempotentReplay: true,
                        appeal: dtoFor(current),
                        result: publicResultDto(current, versions)
                    };
                    return;
                }
                if (identical) {
                    throw createAppealError(
                        "This appeal was ruled against a different results version; review the current ranking before ruling again.",
                        409,
                        "SUPERSEDED_RANKING",
                        { currentResultVersion: current.version }
                    );
                }
                throw createAppealError(
                    "This appeal has already been ruled on.",
                    409,
                    "ALREADY_RULED",
                    { currentResultVersion: current.version }
                );
            }

            if (expectedResultVersion !== current.version) {
                throw createAppealError(
                    "The published ranking has changed since this appeal was reviewed; review the current ranking before ruling.",
                    409,
                    "SUPERSEDED_RANKING",
                    { currentResultVersion: current.version }
                );
            }

            const rankedRow = (current.rankings || []).find(
                (row) =>
                    idString(row.registration) ===
                    idString(appeal.registration)
            );
            if (!rankedRow) {
                throw createAppealError(
                    "The appellant's team is not ranked in the current published results.",
                    409,
                    "NOT_RANKED",
                    { currentResultVersion: current.version }
                );
            }

            const ruling = {
                decision,
                reasons,
                certifiedScore,
                ruledBy: req.user._id,
                ruledAt: festivalTime,
                reviewedResultVersion: current.version,
                publishedResultVersion: null
            };

            if (decision === "Rejected") {
                appeal.status = "Rejected";
                appeal.ruling = ruling;
                appeal.rulingHistory = [
                    ...(appeal.rulingHistory || []),
                    ruling
                ];
                await appeal.save({ session });

                await Notification.create(
                    [
                        {
                            recipient: appeal.appellant,
                            actor: req.user._id,
                            event: appeal.event,
                            entry: appeal.registration,
                            eventCode: appeal.eventCode,
                            teamName: appeal.teamName,
                            action: "AppealRuled",
                            title: "Appeal rejected",
                            message: `Your appeal for ${appeal.eventTitle} (${appeal.eventCode}) was rejected. Reason: ${reasons}`,
                            details: {
                                appealId: idString(appeal),
                                decision,
                                criterion: appeal.criterion,
                                reasons,
                                version: current.version,
                                oldRank: rankedRow.rank,
                                newRank: rankedRow.rank,
                                oldTotal: rankedRow.weightedTotal.display,
                                newTotal: rankedRow.weightedTotal.display
                            },
                            occurredAt: festivalTime,
                            notificationKey: `appeal-ruled:${idString(appeal)}:${idString(appeal.appellant)}`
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
                            action: "AppealRejected",
                            entityType: "Appeal",
                            entity: appeal._id,
                            event: appeal.event,
                            occurredAt: festivalTime,
                            before: {
                                status: "Pending",
                                currentVersion: current.version,
                                rank: rankedRow.rank,
                                totalScore: rankedRow.weightedTotal.display
                            },
                            after: {
                                status: "Rejected",
                                currentVersion: current.version,
                                rank: rankedRow.rank,
                                totalScore: rankedRow.weightedTotal.display
                            },
                            details: {
                                criterion: appeal.criterion,
                                reasons,
                                reviewedResultVersion: current.version,
                                publishedResultVersion: null
                            }
                        }
                    ],
                    { session, ordered: true }
                );

                outcome = {
                    status: 200,
                    idempotentReplay: false,
                    appeal: dtoFor(current),
                    result: publicResultDto(current, versions)
                };
                return;
            }

            // Acceptance: the certified score must actually change the
            // exact current disputed average (rational comparison, so
            // a whole number equal to a fractional average is refused
            // only when it is exactly equal).
            const disputed =
                rankedRow.criterionAverages[appeal.criterion];
            if (
                BigInt(certifiedScore) * BigInt(disputed.denominator) ===
                BigInt(disputed.numerator)
            ) {
                throw createAppealError(
                    "The certified score is the same as the current disputed average.",
                    400,
                    "CERTIFIED_SCORE_UNCHANGED",
                    { currentResultVersion: current.version }
                );
            }

            const rankings = buildRevisedRankings(current, appeal, {
                certifiedScore,
                reasons,
                ruledBy: req.user._id,
                ruledAt: festivalTime
            });
            const excludedTeams = plainExcludedTeams(current);
            ruling.publishedResultVersion = current.version + 1;

            const [published] = await CompetitionResult.create(
                [
                    {
                        event: current.event,
                        eventCode: current.eventCode,
                        eventTitle: current.eventTitle,
                        version: ruling.publishedResultVersion,
                        firstPublishedAt: current.firstPublishedAt,
                        publishedAt: festivalTime,
                        publishedBy: req.user._id,
                        source: "Appeal",
                        appeal: appeal._id,
                        rankings,
                        excludedTeams
                    }
                ],
                { session, ordered: true }
            );

            // Judge records are untouched and stay locked (no
            // timestamp bump: the records themselves do not change).
            await Evaluation.updateMany(
                { event: appeal.event },
                { $set: { isLocked: true } },
                { session, timestamps: false }
            );

            appeal.status = "Accepted";
            appeal.ruling = ruling;
            appeal.rulingHistory = [
                ...(appeal.rulingHistory || []),
                ruling
            ];
            await appeal.save({ session });

            const oldByRegistration = new Map(
                (current.rankings || []).map((row) => [
                    idString(row.registration),
                    row
                ])
            );
            const appellantOldRow = rankedRow;
            const appellantNewRow = rankings.find(
                (row) =>
                    idString(row.registration) ===
                    idString(appeal.registration)
            );
            const appellantChange = rankingRowChange(
                appellantOldRow,
                appellantNewRow
            );

            const notifications = [
                {
                    recipient: appeal.appellant,
                    actor: req.user._id,
                    event: appeal.event,
                    entry: appeal.registration,
                    eventCode: appeal.eventCode,
                    teamName: appeal.teamName,
                    action: "AppealRuled",
                    title: "Appeal accepted",
                    message: `Your appeal for ${appeal.eventTitle} (${appeal.eventCode}) was accepted. Your team is now ranked ${appellantChange.newRank} with a total score of ${appellantChange.newTotal}. Reason: ${reasons}`,
                    details: {
                        appealId: idString(appeal),
                        decision,
                        criterion: appeal.criterion,
                        certifiedScore,
                        reasons,
                        version: published.version,
                        oldRank: appellantChange.oldRank,
                        newRank: appellantChange.newRank,
                        oldTotal: appellantChange.oldTotal,
                        newTotal: appellantChange.newTotal,
                        oldCriterionAverage:
                            appellantChange.oldCriterionAverages[
                                appeal.criterion
                            ],
                        newCriterionAverage:
                            appellantChange.newCriterionAverages[
                                appeal.criterion
                            ],
                        oldCriterionAverages:
                            appellantChange.oldCriterionAverages,
                        newCriterionAverages:
                            appellantChange.newCriterionAverages
                    },
                    occurredAt: festivalTime,
                    notificationKey: `appeal-ruled:${idString(appeal)}:${idString(appeal.appellant)}`
                }
            ];

            // Every other member of a team whose rank or displayed
            // averages/total changed is told the results were revised,
            // exactly once each.
            const revisedRecipients = new Map();
            for (const newRow of rankings) {
                const oldRow = oldByRegistration.get(
                    idString(newRow.registration)
                );
                if (!oldRow) continue;
                const change = rankingRowChange(oldRow, newRow);
                if (!change.changed) continue;
                for (const member of newRow.members || []) {
                    const recipientId = idString(member);
                    if (
                        !recipientId ||
                        recipientId === idString(appeal.appellant) ||
                        revisedRecipients.has(recipientId)
                    ) {
                        continue;
                    }
                    revisedRecipients.set(recipientId, {
                        recipient: member,
                        entry: newRow.registration,
                        teamName: newRow.teamName || null,
                        change
                    });
                }
            }
            for (const [recipientId, revised] of revisedRecipients) {
                notifications.push({
                    recipient: revised.recipient,
                    actor: req.user._id,
                    event: appeal.event,
                    entry: revised.entry,
                    eventCode: appeal.eventCode,
                    teamName: revised.teamName,
                    action: "ResultsRevised",
                    title: "Competition results revised",
                    message: `Results for ${appeal.eventTitle} (${appeal.eventCode}) have been revised following an appeal ruling. Your team is now ranked ${revised.change.newRank} with a total score of ${revised.change.newTotal}.`,
                    details: {
                        appealId: idString(appeal),
                        version: published.version,
                        oldRank: revised.change.oldRank,
                        newRank: revised.change.newRank,
                        oldTotal: revised.change.oldTotal,
                        newTotal: revised.change.newTotal,
                        oldCriterionAverages:
                            revised.change.oldCriterionAverages,
                        newCriterionAverages:
                            revised.change.newCriterionAverages
                    },
                    occurredAt: festivalTime,
                    notificationKey: `results-revised:${idString(appeal)}:v${published.version}:${recipientId}`
                });
            }
            await Notification.create(notifications, {
                session,
                ordered: true
            });

            await AuditLog.create(
                [
                    {
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: req.user.name,
                        action: "AppealAccepted",
                        entityType: "Appeal",
                        entity: appeal._id,
                        event: appeal.event,
                        occurredAt: festivalTime,
                        before: {
                            status: "Pending",
                            currentVersion: current.version,
                            rank: appellantChange.oldRank,
                            totalScore: appellantChange.oldTotal
                        },
                        after: {
                            status: "Accepted",
                            currentVersion: published.version,
                            publishedResultVersion: published.version,
                            rank: appellantChange.newRank,
                            totalScore: appellantChange.newTotal,
                            certifiedScore
                        },
                        details: {
                            criterion: appeal.criterion,
                            certifiedScore,
                            reasons,
                            reviewedResultVersion: current.version,
                            publishedResultVersion: published.version
                        }
                    },
                    {
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: req.user.name,
                        action: "CompetitionResultsPublished",
                        entityType: "CompetitionResult",
                        entity: published._id,
                        event: appeal.event,
                        occurredAt: festivalTime,
                        before: {
                            resultsPublished: true,
                            currentVersion: current.version
                        },
                        after: {
                            resultsPublished: true,
                            currentVersion: published.version,
                            version: published.version
                        },
                        details: {
                            version: published.version,
                            source: "Appeal",
                            appealId: idString(appeal),
                            rankedTeamCount: rankings.length,
                            excludedTeamCount: excludedTeams.length
                        }
                    }
                ],
                { session, ordered: true }
            );

            outcome = {
                status: 200,
                idempotentReplay: false,
                appeal: dtoFor(published),
                result: publicResultDto(published, [
                    ...versions,
                    published
                ])
            };
        });

        return res.status(outcome.status).json({
            success: true,
            idempotentReplay: outcome.idempotentReplay,
            appeal: outcome.appeal,
            result: outcome.result
        });
    } catch (error) {
        return sendAppealError(res, error, "Failed to rule on appeal.");
    } finally {
        await session.endSession();
    }
};

export default ruleAppeal;
