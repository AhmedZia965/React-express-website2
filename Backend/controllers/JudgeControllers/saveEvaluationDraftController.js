import mongoose from "mongoose";

import Evaluation from "../../models/Evaluation.js";
import {
    SCORE_FIELDS,
    createEvaluationError,
    evaluationDto,
    lockFestivalForEvaluation,
    requireEligibleTeam,
    sendEvaluationError,
    validateScores
} from "../../utils/evaluations.js";

// Private partial draft. Saving a draft never replaces a submitted
// score; an unfinished revision stays a draft until it is submitted.
const saveEvaluationDraft = async (req, res) => {
    const session = await mongoose.startSession();
    try {
        const scores = validateScores(req.body?.scores);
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

            const merged = {
                design: evaluation?.draftScores?.design ?? null,
                execution: evaluation?.draftScores?.execution ?? null,
                impact: evaluation?.draftScores?.impact ?? null,
                ...scores
            };
            const unchanged =
                evaluation?.draftScores &&
                SCORE_FIELDS.every(
                    (field) =>
                        (evaluation.draftScores[field] ?? null) ===
                        merged[field]
                );
            if (unchanged) {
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

            if (!evaluation) {
                evaluation = new Evaluation({
                    event: event._id,
                    registration: entry.registration,
                    judge: req.user._id
                });
            }
            evaluation.draftScores = merged;
            evaluation.draftUpdatedAt = festivalTime;
            evaluation.evaluationVersion =
                (evaluation.evaluationVersion || 0) + 1;
            await evaluation.save({ session });

            result = {
                evaluation: evaluationDto(evaluation),
                idempotentReplay: false
            };
        });

        return res.status(200).json({ success: true, ...result });
    } catch (error) {
        return sendEvaluationError(res, error, "Failed to save draft.");
    } finally {
        await session.endSession();
    }
};

export default saveEvaluationDraft;
