import Evaluation from "../../models/Evaluation.js";
import {
    evaluationDto,
    requireEligibleTeam,
    sendEvaluationError
} from "../../utils/evaluations.js";

// A judge's own evaluation for one eligible team, including every
// preserved submitted version. Other judges' scores are never read here.
const getEvaluationHistory = async (req, res) => {
    try {
        const { event, entry } = await requireEligibleTeam(
            req.user._id,
            req.params.eventId,
            req.params.registrationId
        );
        const evaluation = await Evaluation.findOne({
            event: event._id,
            registration: entry.registration,
            judge: req.user._id
        });

        return res.status(200).json({
            success: true,
            evaluation: evaluationDto(evaluation),
            history: (evaluation?.submissionHistory || []).map((version) => ({
                version: version.version,
                scores: version.scores,
                submittedBy: version.submittedBy,
                submittedAt: version.submittedAt
            }))
        });
    } catch (error) {
        return sendEvaluationError(
            res,
            error,
            "Failed to retrieve evaluation history."
        );
    }
};

export default getEvaluationHistory;
