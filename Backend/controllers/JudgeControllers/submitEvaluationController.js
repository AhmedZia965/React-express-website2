import mongoose from "mongoose";

import Evaluation from "../../models/Evaluation.js";
import AuditLog from "../../models/AuditLog.js";
import {
    createEvaluationError,
    evaluationDto,
    lockFestivalForEvaluation,
    requireEligibleTeam,
    scoresEqual,
    sendEvaluationError,
    validateScores
} from "../../utils/evaluations.js";

// Submits (or revises) this judge's scores for one eligible team.
// Every submitted version is preserved with author and festival time.
// An identical retry returns the recorded version with no new effects.
const submitEvaluation = async (req, res) => {
    const session = await mongoose.startSession();
    try {
        const scores = validateScores(req.body?.scores, {
            requireAll: true
        });
        const expected = req.body?.expectedEvaluationVersion;
        if (
            expected !== undefined &&
            (!Number.isInteger(expected) || expected < 0)
        ) {
            throw createEvaluationError(
                "A valid expected evaluation version is required.",
                400,
                "INVALID_VERSION"
            );
        }

        let result;
        await session.withTransaction(async () => {
            const festivalTime = await lockFestivalForEvaluation(session);
            const { event, entry } = await requireEligibleTeam(
                req.user._id,
                req.params.eventId,
                req.params.registrationId,
                session
            );

            let evaluation = await Evaluation.findOne({
                event: event._id,
                registration: entry.registration,
                judge: req.user._id
            }).session(session);

            if (evaluation?.isLocked) {
                throw createEvaluationError(
                    "Evaluations are locked for this competition.",
                    409,
                    "EVALUATION_LOCKED"
                );
            }

            if (scoresEqual(evaluation?.submittedScores, scores)) {
                result = {
                    evaluation: evaluationDto(evaluation),
                    idempotentReplay: true
                };
                return;
            }

            if (
                expected !== undefined &&
                expected !== (evaluation?.evaluationVersion || 0)
            ) {
                const error = createEvaluationError(
                    "This evaluation has changed. Refresh and try again.",
                    409,
                    "STALE_EVALUATION_VERSION"
                );
                error.currentEvaluation = evaluationDto(evaluation);
                throw error;
            }

            const previousVersion =
                evaluation?.submissionHistory?.length || 0;
            if (!evaluation) {
                evaluation = new Evaluation({
                    event: event._id,
                    registration: entry.registration,
                    judge: req.user._id
                });
            }

            const version = previousVersion + 1;
            evaluation.submissionHistory.push({
                scores,
                submittedBy: req.user._id,
                submittedAt: festivalTime,
                version
            });
            evaluation.submittedScores = scores;
            evaluation.submittedAt = festivalTime;
            // A draft matching what was just submitted is consumed; a
            // different unfinished revision is kept as a private draft.
            if (scoresEqual(evaluation.draftScores, scores)) {
                evaluation.draftScores = null;
                evaluation.draftUpdatedAt = null;
            }
            evaluation.evaluationVersion =
                (evaluation.evaluationVersion || 0) + 1;
            await evaluation.save({ session });

            // Audit the act and version only — never the score values,
            // so unpublished evaluations stay private to their author.
            await AuditLog.create(
                [
                    {
                        actorType: "User",
                        actor: req.user._id,
                        actorLabel: req.user.name,
                        action:
                            previousVersion === 0
                                ? "EvaluationSubmitted"
                                : "EvaluationRevised",
                        entityType: "Evaluation",
                        entity: evaluation._id,
                        event: event._id,
                        occurredAt: festivalTime,
                        before: {
                            submitted: previousVersion > 0,
                            version: previousVersion
                        },
                        after: { submitted: true, version },
                        details: {
                            registration: entry.registration,
                            judge: req.user._id
                        }
                    }
                ],
                { session, ordered: true }
            );

            result = {
                evaluation: evaluationDto(evaluation),
                idempotentReplay: false
            };
        });

        return res.status(200).json({ success: true, ...result });
    } catch (error) {
        return sendEvaluationError(
            res,
            error,
            "Failed to submit evaluation."
        );
    } finally {
        await session.endSession();
    }
};

export default submitEvaluation;
