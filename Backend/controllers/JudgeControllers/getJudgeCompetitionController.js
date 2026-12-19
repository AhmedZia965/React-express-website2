import {
    buildJudgeCompetition,
    loadAssignedCompetition,
    sendEvaluationError
} from "../../utils/evaluations.js";

const getJudgeCompetition = async (req, res) => {
    try {
        const event = await loadAssignedCompetition(
            req.user._id,
            req.params.eventId
        );
        const competition = await buildJudgeCompetition(req.user._id, event);
        return res.status(200).json({ success: true, competition });
    } catch (error) {
        return sendEvaluationError(
            res,
            error,
            "Failed to retrieve competition."
        );
    }
};

export default getJudgeCompetition;
