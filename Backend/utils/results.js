import Attendance from "../models/Attendance.js";
import CompetitionResult from "../models/CompetitionResult.js";
import Evaluation from "../models/Evaluation.js";
import EventRegistration from "../models/EventRegistration.js";
import { evaluateQualification } from "./attendance.js";
import { idString } from "./evaluations.js";
import { rankTeams } from "./ranking.js";

export const REQUIRED_JUDGE_COUNT = 3;

export const createResultsError = (message, statusCode = 400, code) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (code) error.code = code;
    return error;
};

// `?version=` is optional; when present it must be a positive whole
// number. Returns null for "the current version".
export const parseVersionParam = (raw) => {
    if (raw === undefined || raw === null || raw === "") return null;
    if (!/^[1-9]\d*$/.test(String(raw))) {
        throw createResultsError(
            "Version must be a positive whole number.",
            400,
            "INVALID_VERSION"
        );
    }
    return Number(raw);
};

const withSession = (query, session) =>
    session ? query.session(session) : query;

export const loadResultVersions = (eventId, session) =>
    withSession(
        CompetitionResult.find({ event: eventId }).sort({ version: 1 }),
        session
    );

export const currentResult = (versions) =>
    versions && versions.length > 0
        ? versions[versions.length - 1]
        : null;

export const selectResultVersion = (versions, requestedVersion) => {
    if (!versions || versions.length === 0) return null;
    if (requestedVersion === null || requestedVersion === undefined) {
        return currentResult(versions);
    }
    const selected = versions.find(
        (result) => result.version === requestedVersion
    );
    if (!selected) {
        throw createResultsError(
            "That results version has not been published.",
            404,
            "RESULT_VERSION_NOT_FOUND"
        );
    }
    return selected;
};

export const publicationState = (versions) => {
    const current = currentResult(versions);
    return {
        resultsPublished: Boolean(current),
        published: Boolean(current),
        currentVersion: current?.version ?? null,
        firstPublishedAt: current?.firstPublishedAt ?? null,
        publishedAt: current?.publishedAt ?? null,
        availableVersions: (versions || []).map(
            (result) => result.version
        )
    };
};

// Readiness is counts and reasons only: unpublished scores are never
// part of it, so it is safe for the organizer progress view.
export const assessResultsReadiness = ({ event, attendance, evaluations }) => {
    const blockers = [];
    const assignedJudges = [
        ...new Set((event.assignedJudges || []).map(idString))
    ].filter(Boolean);
    const attendanceFinal = Boolean(attendance?.isFinalized);
    const isCompetition = event.format === "Competition";

    if (!isCompetition) {
        blockers.push({
            code: "WORKSHOP_NOT_SCORED",
            message: "Workshops do not have competition results."
        });
    }
    if (event.isCancelled) {
        blockers.push({
            code: "EVENT_CANCELLED",
            message: "Results cannot be published for a cancelled event."
        });
    }
    if (!event.isPublished) {
        blockers.push({
            code: "EVENT_NOT_PUBLISHED",
            message: "The event must be published before results can be published."
        });
    }
    if (!event.isScheduled) {
        blockers.push({
            code: "EVENT_NOT_SCHEDULED",
            message: "The event must be scheduled before results can be published."
        });
    }
    if (!attendanceFinal) {
        blockers.push({
            code: "ATTENDANCE_NOT_FINAL",
            message: "Attendance must be final before results can be published."
        });
    }
    if (isCompetition && assignedJudges.length !== REQUIRED_JUDGE_COUNT) {
        blockers.push({
            code: "JUDGES_NOT_ASSIGNED",
            message: "Exactly three judges must be assigned to the competition."
        });
    }

    const entries =
        isCompetition && attendanceFinal ? attendance.entries || [] : [];
    const qualified = entries.map((entry) => ({
        entry,
        qualification: evaluateQualification(entry, event.format, true)
    }));
    const eligible = qualified.filter(
        ({ qualification }) =>
            qualification.eligibilityStatus === "Eligible"
    );
    const excluded = qualified.filter(
        ({ qualification }) =>
            qualification.eligibilityStatus !== "Eligible"
    );

    const submittedByRegistration = new Map();
    for (const evaluation of evaluations || []) {
        if (!evaluation.submittedScores) continue;
        const judgeId = idString(evaluation.judge);
        if (!assignedJudges.includes(judgeId)) continue;
        const registrationId = idString(evaluation.registration);
        if (!submittedByRegistration.has(registrationId)) {
            submittedByRegistration.set(registrationId, new Set());
        }
        submittedByRegistration.get(registrationId).add(judgeId);
    }

    const missingEvaluations = [];
    let submittedSubmissions = 0;
    for (const { entry } of eligible) {
        const submittedCount =
            submittedByRegistration.get(idString(entry.registration))
                ?.size || 0;
        submittedSubmissions += submittedCount;
        if (submittedCount < REQUIRED_JUDGE_COUNT) {
            missingEvaluations.push({
                registrationId: idString(entry.registration),
                teamName: entry.teamName || null,
                submittedCount,
                requiredCount: REQUIRED_JUDGE_COUNT,
                missingCount: REQUIRED_JUDGE_COUNT - submittedCount
            });
        }
    }

    if (isCompetition && attendanceFinal && eligible.length === 0) {
        blockers.push({
            code: "NO_QUALIFIED_TEAMS",
            message: "No team qualified, so there are no results to publish."
        });
    }
    if (missingEvaluations.length > 0) {
        blockers.push({
            code: "MISSING_EVALUATIONS",
            message:
                "Every qualified team needs submitted evaluations from all three judges before results can be published."
        });
    }

    const ready = blockers.length === 0;
    return {
        ready,
        readyForPublication: ready,
        blockers,
        missingEvaluations,
        eligibleTeamCount: eligible.length,
        excludedTeamCount: excluded.length,
        assignedJudgeCount: assignedJudges.length,
        requiredJudgeCount: REQUIRED_JUDGE_COUNT,
        expectedSubmissions: eligible.length * REQUIRED_JUDGE_COUNT,
        submittedSubmissions,
        attendanceFinalized: attendanceFinal
    };
};

// Everything a results endpoint needs for one event, in one place.
export const loadResultsContext = async (event, session) => {
    const [attendance, evaluations, versions] = await Promise.all([
        withSession(Attendance.findOne({ event: event._id }), session),
        withSession(Evaluation.find({ event: event._id }), session),
        loadResultVersions(event._id, session)
    ]);
    const registrationIds = (attendance?.entries || []).map(
        (entry) => entry.registration
    );
    const registrations =
        registrationIds.length > 0
            ? await withSession(
                  EventRegistration.find({
                      _id: { $in: registrationIds }
                  }).select(
                      "teamName originalCaptain originalMembers members submissionSequence submittedAt"
                  ),
                  session
              )
            : [];
    return { attendance, evaluations, versions, registrations };
};

// Publication state plus readiness, as embedded in organizer responses.
export const resultsStateDto = (event, { attendance, evaluations, versions }) => ({
    ...publicationState(versions),
    readiness: assessResultsReadiness({ event, attendance, evaluations })
});

const memberIds = (entry) =>
    (entry.members || []).map((member) => member.participant);

// Builds the immutable snapshot rows for a publication from the current
// submitted scores, final attendance qualification and each team's
// original submission order.
export const buildPublicationSnapshot = ({
    event,
    attendance,
    evaluations,
    registrations
}) => {
    const registrationById = new Map(
        (registrations || []).map((registration) => [
            idString(registration),
            registration
        ])
    );
    const assignedJudges = (event.assignedJudges || []).map(idString);
    const evaluationByTeamJudge = new Map(
        (evaluations || []).map((evaluation) => [
            `${idString(evaluation.registration)}:${idString(evaluation.judge)}`,
            evaluation
        ])
    );

    const eligibleTeams = [];
    const excludedTeams = [];
    for (const entry of attendance?.entries || []) {
        const qualification = evaluateQualification(
            entry,
            event.format,
            true
        );
        const registration = registrationById.get(
            idString(entry.registration)
        );
        const base = {
            registration: entry.registration,
            teamName: entry.teamName || registration?.teamName || null,
            originalCaptain:
                entry.originalCaptain ||
                registration?.originalCaptain ||
                null,
            members: memberIds(entry)
        };
        if (qualification.eligibilityStatus !== "Eligible") {
            excludedTeams.push({
                ...base,
                exclusionReason: qualification.exclusionReason,
                presentCount: qualification.presentCount,
                requiredPresentCount: qualification.requiredPresentCount,
                submittedRosterSize: qualification.submittedRosterSize,
                captainPresent: qualification.captainPresent
            });
            continue;
        }
        const teamEvaluations = assignedJudges
            .map((judgeId) =>
                evaluationByTeamJudge.get(
                    `${idString(entry.registration)}:${judgeId}`
                )
            )
            .filter((evaluation) => evaluation?.submittedScores);
        eligibleTeams.push({
            ...base,
            submissionSequence:
                registration?.submissionSequence ?? null,
            submittedAt: registration?.submittedAt ?? null,
            scoreSets: teamEvaluations.map(
                (evaluation) => evaluation.submittedScores
            ),
            evaluations: teamEvaluations.map((evaluation) => ({
                judge: evaluation.judge,
                evaluation: evaluation._id,
                version:
                    evaluation.submissionHistory?.[
                        evaluation.submissionHistory.length - 1
                    ]?.version || 1,
                scores: {
                    design: evaluation.submittedScores.design,
                    execution: evaluation.submittedScores.execution,
                    impact: evaluation.submittedScores.impact
                }
            })),
            certifiedOverrides: []
        });
    }

    const rankings = rankTeams(eligibleTeams).map((team) => ({
        registration: team.registration,
        teamName: team.teamName,
        originalCaptain: team.originalCaptain,
        members: team.members,
        rank: team.rank,
        submissionSequence: team.submissionSequence,
        submittedAt: team.submittedAt,
        criterionAverages: team.criterionAverages,
        weightedTotal: team.weightedTotal,
        evaluations: team.evaluations,
        certifiedOverrides: team.certifiedOverrides
    }));

    return { rankings, excludedTeams };
};

const rankingDto = (row) => ({
    rank: row.rank,
    registrationId: idString(row.registration),
    teamName: row.teamName || null,
    criterionAverages: {
        design: row.criterionAverages.design.display,
        execution: row.criterionAverages.execution.display,
        impact: row.criterionAverages.impact.display
    },
    totalScore: row.weightedTotal.display
});

const excludedDto = (row) => ({
    registrationId: idString(row.registration),
    teamName: row.teamName || null,
    exclusionReason: row.exclusionReason || null,
    presentCount: row.presentCount,
    requiredPresentCount: row.requiredPresentCount,
    submittedRosterSize: row.submittedRosterSize,
    captainPresent: row.captainPresent
});

// Public view of one published version: ranks, criterion averages and
// totals as two-decimal strings, plus excluded teams with their reason
// and qualification counts. No rosters, emails or individual scores.
export const publicResultDto = (result, versions) => ({
    eventId: idString(result.event),
    eventCode: result.eventCode,
    eventTitle: result.eventTitle,
    version: result.version,
    currentVersion: currentResult(versions)?.version ?? result.version,
    isCurrentVersion:
        result.version ===
        (currentResult(versions)?.version ?? result.version),
    firstPublishedAt: result.firstPublishedAt,
    publishedAt: result.publishedAt,
    source: result.source,
    availableVersions: (versions || [result]).map(
        (candidate) => candidate.version
    ),
    rankings: [...(result.rankings || [])]
        .sort((left, right) => left.rank - right.rank)
        .map(rankingDto),
    excludedTeams: (result.excludedTeams || []).map(excludedDto)
});

export const resultVersionSummary = (result) => ({
    version: result.version,
    source: result.source,
    firstPublishedAt: result.firstPublishedAt,
    publishedAt: result.publishedAt,
    publishedBy: idString(result.publishedBy),
    rankedTeamCount: (result.rankings || []).length,
    excludedTeamCount: (result.excludedTeams || []).length
});

// The caller's own outcome in one published version, or null when their
// registration is not part of that version.
export const participantResultDto = (result, versions, registrationId) => {
    const base = {
        eventId: idString(result.event),
        eventCode: result.eventCode,
        eventTitle: result.eventTitle,
        registrationId: idString(registrationId),
        version: result.version,
        currentVersion: currentResult(versions)?.version ?? result.version,
        isCurrentVersion:
            result.version ===
            (currentResult(versions)?.version ?? result.version),
        firstPublishedAt: result.firstPublishedAt,
        publishedAt: result.publishedAt,
        source: result.source,
        availableVersions: (versions || [result]).map(
            (candidate) => candidate.version
        )
    };
    const ranked = (result.rankings || []).find(
        (row) => idString(row.registration) === idString(registrationId)
    );
    if (ranked) {
        return {
            ...base,
            status: "Ranked",
            teamName: ranked.teamName || null,
            rank: ranked.rank,
            criterionAverages: {
                design: ranked.criterionAverages.design.display,
                execution: ranked.criterionAverages.execution.display,
                impact: ranked.criterionAverages.impact.display
            },
            totalScore: ranked.weightedTotal.display,
            exclusionReason: null
        };
    }
    const excluded = (result.excludedTeams || []).find(
        (row) => idString(row.registration) === idString(registrationId)
    );
    if (excluded) {
        return {
            ...base,
            status: "Excluded",
            teamName: excluded.teamName || null,
            rank: null,
            criterionAverages: null,
            totalScore: null,
            exclusionReason: excluded.exclusionReason || null,
            presentCount: excluded.presentCount,
            requiredPresentCount: excluded.requiredPresentCount,
            submittedRosterSize: excluded.submittedRosterSize,
            captainPresent: excluded.captainPresent
        };
    }
    return null;
};

export const sendResultsError = (res, error, fallbackMessage) => {
    if (error?.statusCode) {
        return res.status(error.statusCode).json({
            success: false,
            message: error.message,
            ...(error.code ? { code: error.code } : {}),
            ...(error.blockers ? { blockers: error.blockers } : {}),
            ...(error.readiness ? { readiness: error.readiness } : {}),
            ...(error.results ? { results: error.results } : {})
        });
    }
    console.error(fallbackMessage, error);
    return res.status(500).json({
        success: false,
        message: fallbackMessage
    });
};
