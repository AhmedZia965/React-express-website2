
import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../apiConfig.js";

// Get Authentication Token
const getToken = () => {
    return localStorage.getItem("token");
};

// Get Judge Profile
export const getJudgeProfile = async () => {
    const response = await axios.get(
        `${BASE_URL}/judge/profile`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Assigned Competitions
export const getAssignedCompetitions = async () => {
    const response = await axios.get(
        `${BASE_URL}/judge/competitions`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Assigned Competition Details
export const getJudgeCompetition = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/judge/competitions/${eventId}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Own Evaluation History For A Team
export const getEvaluationHistory = async (eventId, registrationId) => {
    const response = await axios.get(
        `${BASE_URL}/judge/competitions/${eventId}/teams/${registrationId}/evaluation`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Save Private Evaluation Draft
// draftData.expectedEvaluationVersion is required by the server:
// pass the evaluationVersion from the evaluation that was loaded
// (0 before the first draft/submission). A stale version is
// rejected with 409 STALE_EVALUATION_VERSION plus currentEvaluation.
// It is always sent, defaulting to 0 only if a caller omits it.
export const saveEvaluationDraft = async (
    eventId,
    registrationId,
    draftData
) => {
    const response = await axios.put(
        `${BASE_URL}/judge/competitions/${eventId}/teams/${registrationId}/draft`,
        {
            ...draftData,
            expectedEvaluationVersion:
                draftData?.expectedEvaluationVersion ?? 0
        },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Submit Or Revise Evaluation
// evaluationData.expectedEvaluationVersion is required by the
// server, exactly as for drafts (see saveEvaluationDraft above).
export const submitEvaluation = async (
    eventId,
    registrationId,
    evaluationData
) => {
    const response = await axios.post(
        `${BASE_URL}/judge/competitions/${eventId}/teams/${registrationId}/submit`,
        {
            ...evaluationData,
            expectedEvaluationVersion:
                evaluationData?.expectedEvaluationVersion ?? 0
        },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
