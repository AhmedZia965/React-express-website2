import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import getJudgeProfile from "../controllers/JudgeControllers/getJudgeProfileController.js";
import getAssignedCompetitions from "../controllers/JudgeControllers/getAssignedCompetitionsController.js";
import getJudgeCompetition from "../controllers/JudgeControllers/getJudgeCompetitionController.js";
import getEvaluationHistory from "../controllers/JudgeControllers/getEvaluationHistoryController.js";
import saveEvaluationDraft from "../controllers/JudgeControllers/saveEvaluationDraftController.js";
import submitEvaluation from "../controllers/JudgeControllers/submitEvaluationController.js";

const router = express.Router();

// Router-level protection: judges only ever see their own assignments
// and their own evaluations.
router.use(authMiddleware);
router.use(roleMiddleware("Judge"));

router.get("/profile", getJudgeProfile);
router.get("/competitions", getAssignedCompetitions);
router.get("/competitions/:eventId", getJudgeCompetition);
router.get(
    "/competitions/:eventId/teams/:registrationId/evaluation",
    getEvaluationHistory
);
router.put(
    "/competitions/:eventId/teams/:registrationId/draft",
    saveEvaluationDraft
);
router.post(
    "/competitions/:eventId/teams/:registrationId/submit",
    submitEvaluation
);

export default router;
