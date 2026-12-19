import mongoose from "mongoose";

import Event from "../models/Event.js";
import Attendance from "../models/Attendance.js";
import Evaluation from "../models/Evaluation.js";
import Festival from "../models/Festival.js";
import CompetitionResult from "../models/CompetitionResult.js";
import { evaluateQualification } from "./attendance.js";

export const SCORE_FIELDS = ["design", "execution", "impact"];

export const createEvaluationError = (message, statusCode = 400, code) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (code) error.code = code;
    return error;
};

export const idString = (value) =>
    value ? (value._id || value).toString() : null;

export const validateScores = (scores, { requireAll = false } = {}) => {
    if (!scores || typeof scores !== "object" || Array.isArray(scores)) {
        throw createEvaluationError(
            "Scores must be provided as an object.",
            400,
            "INVALID_SCORES"
        );
    }

    const unknown = Object.keys(scores).filter(
        (field) => !SCORE_FIELDS.includes(field)
    );
    if (unknown.length > 0) {
        throw createEvaluationError(
            `Unknown score field: ${unknown[0]}.`,
            400,
            "INVALID_SCORES"
        );
    }

    const cleaned = {};
    for (const field of SCORE_FIELDS) {
        if (!(field in scores)) {
            if (requireAll) {
                throw createEvaluationError(
                    "Design, Execution and Impact scores are all required to submit.",
                    400,
                    "INCOMPLETE_SCORES"
                );
            }
            continue;
        }
        const value = scores[field];
        if (value === null && !requireAll) {
            cleaned[field] = null;
            continue;
        }
        if (!Number.isInteger(value) || value < 0 || value > 100) {
            throw createEvaluationError(
                "Each score must be a whole number between 0 and 100.",
                400,
                "INVALID_SCORES"
            );
        }
        cleaned[field] = value;
    }

    if (Object.keys(cleaned).length === 0) {
        throw createEvaluationError(
            "At least one score is required.",
            400,
            "INVALID_SCORES"
        );
    }
    return cleaned;
};

export const scoresEqual = (left, right) =>
    Boolean(left && right) &&
    SCORE_FIELDS.every((field) => left[field] === right[field]);

const withSession = (query, session) =>
    session ? query.session(session) : query;

// Loads a competition only when this judge is assigned to it. An
// unassigned competition is forbidden rather than described, so no
// session, roster or score information leaks to other judges.
export const loadAssignedCompetition = async (judgeId, eventId, session) => {
    if (!mongoose.Types.ObjectId.isValid(eventId)) {
        throw createEvaluationError(
            "A valid competition ID is required.",
            400,
            "INVALID_EVENT_ID"
        );
    }

    const event = await withSession(
        Event.findById(eventId).populate("venue", "code name capacity"),
        session
    );
    if (!event) {
        throw createEvaluationError("Competition not found.", 404, "NOT_FOUND");
    }
    if (event.format !== "Competition") {
        throw createEvaluationError(
            "Workshops are not competitively scored.",
            409,
            "WORKSHOP_NOT_SCORED"
        );
    }
    const assigned = (event.assignedJudges || []).some(
        (judge) => idString(judge) === idString(judgeId)
    );
    if (!assigned || event.isCancelled) {
        throw createEvaluationError(
            "You are not assigned to this competition.",
            403,
            "NOT_ASSIGNED"
        );
    }
    if (!event.isScheduled) {
        throw createEvaluationError(
            "This competition has not been scheduled yet.",
            409,
            "NOT_SCHEDULED"
        );
    }
    return event;
};

export const loadAttendanceForEvent = (eventId, session) =>
    withSession(Attendance.findOne({ event: eventId }), session);

export const teamDto = (entry, event, attendance, ownEvaluation = null) => {
    const qualification = evaluateQualification(
        entry,
        event.format,
        attendance?.isFinalized
    );
    const captainMember = entry.originalCaptain
        ? (entry.members || []).find(
              (member) =>
                  idString(member.participant) ===
                  idString(entry.originalCaptain)
          )
        : null;

    return {
        registrationId: idString(entry.registration),
        entryType: entry.entryType,
        teamName: entry.teamName || null,
        captain: captainMember
            ? {
                  id: idString(captainMember.participant),
                  name: captainMember.name
              }
            : null,
        rosterSize: qualification.submittedRosterSize,
        presentCount: qualification.presentCount,
        requiredPresentCount: qualification.requiredPresentCount,
        captainPresent: qualification.captainPresent,
        eligibilityStatus: qualification.eligibilityStatus,
        exclusionReason: qualification.exclusionReason,
        qualification,
        evaluation: ownEvaluation
            ? evaluationDto(ownEvaluation)
            : emptyEvaluationDto()
    };
};

export const emptyEvaluationDto = () => ({
    status: "NotStarted",
    draftScores: null,
    draftUpdatedAt: null,
    submittedScores: null,
    submittedAt: null,
    version: 0,
    evaluationVersion: 0,
    historyCount: 0,
    isLocked: false
});

export const evaluationDto = (evaluation) => {
    if (!evaluation) return emptyEvaluationDto();
    const history = evaluation.submissionHistory || [];
    const latest = history[history.length - 1] || null;
    return {
        id: idString(evaluation),
        status: evaluation.submittedScores
            ? "Submitted"
            : evaluation.draftScores
              ? "Draft"
              : "NotStarted",
        draftScores: evaluation.draftScores || null,
        draftUpdatedAt: evaluation.draftUpdatedAt || null,
        submittedScores: evaluation.submittedScores || null,
        submittedAt: evaluation.submittedAt || null,
        version: latest?.version || 0,
        evaluationVersion: evaluation.evaluationVersion || 0,
        historyCount: history.length,
        isLocked: Boolean(evaluation.isLocked),
        lockedAt: evaluation.lockedAt || null
    };
};

export const competitionSummary = (
    event,
    attendance,
    ownEvaluations = [],
    publication = null
) => {
    const entries = attendance?.entries || [];
    const eligible = attendance?.isFinalized
        ? entries.filter(
              (entry) =>
                  evaluateQualification(entry, event.format, true)
                      .eligibilityStatus === "Eligible"
          )
        : [];
    const eligibleIds = new Set(
        eligible.map((entry) => idString(entry.registration))
    );
    const ownForEligible = ownEvaluations.filter((evaluation) =>
        eligibleIds.has(idString(evaluation.registration))
    );
    const submittedCount = ownForEligible.filter(
        (evaluation) => evaluation.submittedScores
    ).length;
    const draftCount = ownForEligible.filter(
        (evaluation) => !evaluation.submittedScores && evaluation.draftScores
    ).length;

    return {
        id: idString(event),
        _id: idString(event),
        code: event.code,
        title: event.title,
        description: event.description,
        format: event.format,
        festivalDay: event.festivalDay,
        venue: event.venue
            ? {
                  id: idString(event.venue),
                  _id: idString(event.venue),
                  code: event.venue.code,
                  name: event.venue.name,
                  capacity: event.venue.capacity
              }
            : null,
        sessionStart: event.sessionStart,
        sessionEnd: event.sessionEnd,
        isScheduled: event.isScheduled,
        isPublished: event.isPublished,
        resultsPublished: Boolean(publication?.resultsPublished),
        resultsVersion: publication?.currentVersion ?? null,
        evaluationsLocked: Boolean(
            publication?.resultsPublished ||
                ownEvaluations.some((evaluation) => evaluation.isLocked)
        ),
        attendanceOpened: Boolean(attendance),
        attendanceFinalized: Boolean(attendance?.isFinalized),
        canEvaluate: Boolean(attendance?.isFinalized),
        canEvaluateReason: attendance?.isFinalized
            ? null
            : attendance
              ? "Attendance must be final before teams can be scored."
              : "Attendance has not been opened for this competition yet.",
        progress: {
            eligibleTeamCount: eligible.length,
            submittedCount,
            draftCount,
            remainingCount: Math.max(eligible.length - submittedCount, 0),
            percentComplete:
                eligible.length === 0
                    ? 0
                    : Math.round((submittedCount / eligible.length) * 100)
        }
    };
};

export const buildJudgeCompetition = async (judgeId, event, session) => {
    const attendance = await loadAttendanceForEvent(event._id, session);
    const ownEvaluations = await withSession(
        Evaluation.find({ event: event._id, judge: judgeId }),
        session
    );
    const latestResult = await withSession(
        CompetitionResult.findOne({ event: event._id }).sort({
            version: -1
        }),
        session
    );
    const publication = latestResult
        ? {
              resultsPublished: true,
              currentVersion: latestResult.version
          }
        : null;
    const ownByRegistration = new Map(
        ownEvaluations.map((evaluation) => [
            idString(evaluation.registration),
            evaluation
        ])
    );

    const teams = [];
    const excludedTeams = [];
    if (attendance?.isFinalized) {
        for (const entry of attendance.entries || []) {
            const dto = teamDto(
                entry,
                event,
                attendance,
                ownByRegistration.get(idString(entry.registration))
            );
            if (dto.eligibilityStatus === "Eligible") teams.push(dto);
            else excludedTeams.push(dto);
        }
    }

    return {
        ...competitionSummary(event, attendance, ownEvaluations, publication),
        eligibleTeams: teams,
        teams,
        excludedTeams
    };
};

// Serializes evaluation writes with the same festival coordination lock
// the scheduling/registration flows use, and returns festival time.
export const lockFestivalForEvaluation = async (session) => {
    const lock = await Festival.updateOne(
        { _id: "UNIVERSITY_TECH_FESTIVAL" },
        { $inc: { registrationVersion: 1 } },
        { session }
    );
    if (lock.matchedCount !== 1) {
        throw createEvaluationError(
            "Festival has not been configured.",
            404,
            "FESTIVAL_NOT_CONFIGURED"
        );
    }
    const festival = await Festival.findOne().session(session);
    if (!festival?.festivalClock) {
        throw createEvaluationError(
            "Festival clock is unavailable.",
            409,
            "FESTIVAL_CLOCK_UNAVAILABLE"
        );
    }
    return new Date(festival.festivalClock);
};

export const requireEligibleTeam = async (
    judgeId,
    eventId,
    registrationId,
    session
) => {
    if (!mongoose.Types.ObjectId.isValid(registrationId)) {
        throw createEvaluationError(
            "A valid team registration ID is required.",
            400,
            "INVALID_REGISTRATION_ID"
        );
    }
    const event = await loadAssignedCompetition(judgeId, eventId, session);
    const attendance = await loadAttendanceForEvent(event._id, session);
    if (!attendance?.isFinalized) {
        throw createEvaluationError(
            "Attendance must be final before teams can be scored.",
            409,
            "ATTENDANCE_NOT_FINAL"
        );
    }
    const entry = (attendance.entries || []).find(
        (candidate) => idString(candidate.registration) === registrationId
    );
    if (!entry) {
        throw createEvaluationError(
            "This team is not part of the competition roster.",
            404,
            "TEAM_NOT_FOUND"
        );
    }
    const qualification = evaluateQualification(entry, event.format, true);
    if (qualification.eligibilityStatus !== "Eligible") {
        const error = createEvaluationError(
            qualification.exclusionReason ||
                "This team did not qualify and cannot be scored.",
            409,
            "TEAM_NOT_ELIGIBLE"
        );
        error.exclusionReason = qualification.exclusionReason;
        throw error;
    }
    return { event, attendance, entry };
};

export const sendEvaluationError = (res, error, fallbackMessage) => {
    if (error?.statusCode) {
        return res.status(error.statusCode).json({
            success: false,
            message: error.message,
            ...(error.code ? { code: error.code } : {}),
            ...(error.exclusionReason
                ? { exclusionReason: error.exclusionReason }
                : {}),
            ...(error.currentEvaluation
                ? { currentEvaluation: error.currentEvaluation }
                : {})
        });
    }
    console.error(fallbackMessage, error);
    return res.status(500).json({
        success: false,
        message: fallbackMessage
    });
};
