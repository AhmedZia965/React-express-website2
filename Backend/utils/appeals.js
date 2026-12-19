import Appeal from "../models/Appeal.js";
import Attendance from "../models/Attendance.js";
import CompetitionResult from "../models/CompetitionResult.js";
import EventRegistration from "../models/EventRegistration.js";
import Festival from "../models/Festival.js";
import { idString } from "./evaluations.js";
import { CRITERIA, rankTeams } from "./ranking.js";
import { currentResult, loadResultVersions } from "./results.js";

// Appeals may be submitted in [firstPublishedAt, firstPublishedAt + 24h)
// of festival time. A timely appeal stays actionable after the window
// closes, and republishing results never restarts the window because
// every version carries the original firstPublishedAt.
export const APPEAL_WINDOW_MS = 24 * 60 * 60 * 1000;

export const createAppealError = (message, statusCode = 400, code, extra) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (code) error.code = code;
    if (extra) Object.assign(error, extra);
    return error;
};

export const sendAppealError = (res, error, fallbackMessage) => {
    if (error?.statusCode) {
        return res.status(error.statusCode).json({
            success: false,
            message: error.message,
            ...(error.code ? { code: error.code } : {}),
            ...(error.currentResultVersion !== undefined
                ? { currentResultVersion: error.currentResultVersion }
                : {}),
            ...(error.appealWindow
                ? { appealWindow: error.appealWindow }
                : {})
        });
    }
    console.error(fallbackMessage, error);
    return res.status(500).json({
        success: false,
        message: fallbackMessage
    });
};

const withSession = (query, session) =>
    session ? query.session(session) : query;

export const appealWindowEndsAt = (firstPublishedAt) =>
    firstPublishedAt
        ? new Date(new Date(firstPublishedAt).getTime() + APPEAL_WINDOW_MS)
        : null;

export const appealWindowDto = (firstPublishedAt, endsAt, now) => {
    const opensAt = firstPublishedAt ? new Date(firstPublishedAt) : null;
    const closesAt = endsAt
        ? new Date(endsAt)
        : appealWindowEndsAt(opensAt);
    const currentTime = now ? new Date(now).getTime() : null;
    const isOpen = Boolean(
        opensAt &&
            closesAt &&
            currentTime !== null &&
            currentTime >= opensAt.getTime() &&
            currentTime < closesAt.getTime()
    );
    return {
        opensAt,
        closesAt,
        endsAt: closesAt,
        firstPublishedAt: opensAt,
        appealWindowEndsAt: closesAt,
        isOpen,
        hasOpened: Boolean(
            opensAt &&
                currentTime !== null &&
                currentTime >= opensAt.getTime()
        ),
        hasClosed: Boolean(
            closesAt &&
                currentTime !== null &&
                currentTime >= closesAt.getTime()
        ),
        status: !opensAt
            ? "NotOpen"
            : isOpen
              ? "Open"
              : currentTime !== null && currentTime < opensAt.getTime()
                ? "NotOpen"
                : "Closed"
    };
};

// Criterion names are accepted case-insensitively and stored lowercase.
export const parseCriterion = (value) => {
    const criterion =
        typeof value === "string" ? value.trim().toLowerCase() : "";
    if (!CRITERIA.includes(criterion)) {
        throw createAppealError(
            "Criterion must be design, execution or impact.",
            400,
            "INVALID_CRITERION"
        );
    }
    return criterion;
};

export const parseGrounds = (value) => {
    const grounds = typeof value === "string" ? value.trim() : "";
    if (grounds.length < 10 || grounds.length > 1000) {
        throw createAppealError(
            "Grounds must be between 10 and 1000 characters.",
            400,
            "INVALID_GROUNDS"
        );
    }
    return grounds;
};

// Decisions are accepted case-insensitively and stored as
// "Accepted" / "Rejected", matching the appeal status.
export const parseDecision = (value) => {
    const decision =
        typeof value === "string" ? value.trim().toLowerCase() : "";
    if (decision === "accepted") return "Accepted";
    if (decision === "rejected") return "Rejected";
    throw createAppealError(
        "Decision must be Accepted or Rejected.",
        400,
        "INVALID_DECISION"
    );
};

export const parseRulingReasons = (body) => {
    const raw = body?.reasons ?? body?.reason;
    const reasons = typeof raw === "string" ? raw.trim() : "";
    if (reasons.length < 5) {
        throw createAppealError(
            "Ruling reasons of at least 5 characters are required.",
            400,
            "INVALID_RULING_REASONS"
        );
    }
    return reasons;
};

export const parseExpectedResultVersion = (body) => {
    const value = body?.expectedResultVersion;
    if (!Number.isInteger(value) || value < 1) {
        throw createAppealError(
            "expectedResultVersion must be a positive whole number.",
            400,
            "INVALID_EXPECTED_RESULT_VERSION"
        );
    }
    return value;
};

// A certified score is a whole number 0-100 and only an accepted
// appeal may carry one.
export const parseCertifiedScore = (body, decision) => {
    const value = body?.certifiedScore;
    if (decision === "Rejected") {
        if (value !== undefined && value !== null) {
            throw createAppealError(
                "A certified score can only be recorded for an accepted appeal.",
                400,
                "INVALID_CERTIFIED_SCORE"
            );
        }
        return null;
    }
    if (!Number.isInteger(value) || value < 0 || value > 100) {
        throw createAppealError(
            "Certified score must be a whole number between 0 and 100.",
            400,
            "INVALID_CERTIFIED_SCORE"
        );
    }
    return value;
};

export const rulingDto = (ruling) =>
    ruling
        ? {
              decision: ruling.decision,
              reasons: ruling.reasons,
              reason: ruling.reasons,
              certifiedScore: ruling.certifiedScore ?? null,
              ruledBy: idString(ruling.ruledBy),
              ruledAt: ruling.ruledAt,
              reviewedResultVersion: ruling.reviewedResultVersion,
              publishedResultVersion:
                  ruling.publishedResultVersion ?? null
          }
        : null;

// The appeal as participants and administrators see it. The disputed
// average and rank always come from the current ranking row (null when
// the team is no longer ranked there). Only the admin view carries the
// appellant's name and email.
export const appealDto = (
    appeal,
    { appellant = null, current = null, admin = false } = {}
) => {
    const rankedRow = (current?.rankings || []).find(
        (row) =>
            idString(row.registration) === idString(appeal.registration)
    );
    const appellantId = idString(appeal.appellant);
    return {
        id: idString(appeal),
        _id: idString(appeal),
        eventId: idString(appeal.event),
        eventCode: appeal.eventCode,
        eventTitle: appeal.eventTitle,
        event: {
            id: idString(appeal.event),
            code: appeal.eventCode,
            title: appeal.eventTitle
        },
        registrationId: idString(appeal.registration),
        teamName: appeal.teamName || null,
        team: {
            id: idString(appeal.registration),
            registrationId: idString(appeal.registration),
            teamName: appeal.teamName || null,
            name: appeal.teamName || null
        },
        appellantId,
        appellant: admin
            ? {
                  id: appellantId,
                  name: appellant?.name || null,
                  email: appellant?.email || null
              }
            : { id: appellantId },
        members: (appeal.members || []).map(idString),
        criterion: appeal.criterion,
        grounds: appeal.grounds,
        status: appeal.status,
        submittedAt: appeal.submittedAt,
        challengedResultVersion: appeal.challengedResultVersion,
        currentResultVersion: current?.version ?? null,
        firstPublishedAt: appeal.firstPublishedAt,
        appealWindowEndsAt: appeal.appealWindowEndsAt,
        disputedAverage: rankedRow
            ? rankedRow.criterionAverages[appeal.criterion].display
            : null,
        currentRank: rankedRow ? rankedRow.rank : null,
        ruling: rulingDto(appeal.ruling),
        rulingHistory: (appeal.rulingHistory || []).map(rulingDto)
    };
};

export const loadFestivalClock = async (session) => {
    const festival = await withSession(
        Festival.findOne().select("festivalClock"),
        session
    );
    return festival?.festivalClock
        ? new Date(festival.festivalClock)
        : null;
};

// Everything an appeal endpoint needs about one registration: the
// registration, every published version of its event, the caller's
// place in the submitted roster and any appeal already submitted.
// Membership follows the publication snapshot, falling back to the
// submitted roster on the registration / attendance before publication.
export const loadRegistrationAppealContext = async (
    registrationId,
    userId,
    session
) => {
    const registration = await withSession(
        EventRegistration.findById(registrationId),
        session
    );
    if (!registration) return null;

    const [versions, appeal, attendance] = await Promise.all([
        loadResultVersions(registration.event, session),
        withSession(
            Appeal.findOne({
                event: registration.event,
                registration: registration._id
            }),
            session
        ),
        withSession(
            Attendance.findOne({
                event: registration.event,
                "entries.registration": registration._id
            }).select("entries"),
            session
        )
    ]);

    const current = currentResult(versions);
    const rankedRow = (current?.rankings || []).find(
        (row) => idString(row.registration) === idString(registration)
    );
    const excludedRow = (current?.excludedTeams || []).find(
        (row) => idString(row.registration) === idString(registration)
    );

    // The recorded captain is frozen on the ranking row, falling back
    // to the registration before publication (or if the row has none).
    const recordedCaptainId = idString(
        rankedRow?.originalCaptain || registration.originalCaptain
    );

    const memberIds = new Set();
    const addMembers = (members) => {
        for (const member of members || []) {
            const memberId = idString(member?.participant || member);
            if (memberId) memberIds.add(memberId);
        }
    };
    addMembers(rankedRow?.members);
    addMembers(excludedRow?.members);
    addMembers(appeal?.members);
    if (appeal?.appellant) memberIds.add(idString(appeal.appellant));
    addMembers(
        registration.originalMembers?.length
            ? registration.originalMembers
            : registration.members
    );
    if (registration.originalCaptain) {
        memberIds.add(idString(registration.originalCaptain));
    }
    const attendanceEntry = (attendance?.entries || []).find(
        (entry) =>
            idString(entry.registration) === idString(registration)
    );
    addMembers(attendanceEntry?.members);

    const callerId = idString(userId);
    return {
        registration,
        versions,
        current,
        rankedRow: rankedRow || null,
        excludedRow: excludedRow || null,
        appeal: appeal || null,
        recordedCaptainId,
        isMember: memberIds.has(callerId),
        isRecordedCaptain:
            Boolean(recordedCaptainId) && recordedCaptainId === callerId
    };
};

// The caller's own outcome summary for the appeal view, or null before
// any results have been published for the event.
export const appealResultSummary = (context) => {
    const { current, rankedRow, excludedRow } = context;
    if (!current) return null;
    const base = {
        version: current.version,
        currentVersion: current.version,
        firstPublishedAt: current.firstPublishedAt,
        publishedAt: current.publishedAt
    };
    if (rankedRow) {
        return {
            ...base,
            status: "Ranked",
            rank: rankedRow.rank,
            teamName: rankedRow.teamName || null,
            criterionAverages: {
                design: rankedRow.criterionAverages.design.display,
                execution: rankedRow.criterionAverages.execution.display,
                impact: rankedRow.criterionAverages.impact.display
            },
            totalScore: rankedRow.weightedTotal.display,
            exclusionReason: null
        };
    }
    if (excludedRow) {
        return {
            ...base,
            status: "Excluded",
            rank: null,
            teamName: excludedRow.teamName || null,
            criterionAverages: null,
            totalScore: null,
            exclusionReason: excludedRow.exclusionReason || null
        };
    }
    return {
        ...base,
        status: "Unranked",
        rank: null,
        teamName: context.registration.teamName || null,
        criterionAverages: null,
        totalScore: null,
        exclusionReason: null
    };
};

// Whether the caller may submit an appeal right now, with a
// human-readable reason (and stable code) when they may not.
export const assessCanAppeal = (context, festivalTime) => {
    const blocked = (code, reason) => ({
        canAppeal: false,
        canAppealReason: reason,
        canAppealReasonCode: code
    });
    if (context.appeal) {
        return blocked(
            "APPEAL_ALREADY_SUBMITTED",
            "An appeal has already been submitted for this team."
        );
    }
    if (!context.current) {
        return blocked(
            "APPEAL_WINDOW_NOT_OPEN",
            "Results have not been published yet, so the appeal window has not opened."
        );
    }
    if (!context.rankedRow) {
        return blocked(
            "NOT_RANKED",
            "Only a ranked team can appeal its published result."
        );
    }
    if (!context.isRecordedCaptain) {
        return blocked(
            "NOT_RECORDED_CAPTAIN",
            "Only the recorded captain can submit an appeal for this team."
        );
    }
    if (!festivalTime) {
        return blocked(
            "APPEAL_WINDOW_NOT_OPEN",
            "The appeal window is not open."
        );
    }
    const opensAt = new Date(context.current.firstPublishedAt).getTime();
    const closesAt = opensAt + APPEAL_WINDOW_MS;
    const now = new Date(festivalTime).getTime();
    if (now < opensAt) {
        return blocked(
            "APPEAL_WINDOW_NOT_OPEN",
            "The appeal window has not opened yet."
        );
    }
    if (now >= closesAt) {
        return blocked(
            "APPEAL_WINDOW_CLOSED",
            "The 24-hour appeal window has closed."
        );
    }
    return { canAppeal: true, canAppealReason: null, canAppealReasonCode: null };
};

// The current published version for each of the given events, keyed by
// event id, for decorating appeal lists.
export const loadCurrentResultsByEvent = async (eventIds, session) => {
    const uniqueIds = [...new Set((eventIds || []).map(idString))].filter(
        Boolean
    );
    const byEvent = new Map();
    if (uniqueIds.length === 0) return byEvent;
    const versions = await withSession(
        CompetitionResult.find({ event: { $in: uniqueIds } }).sort({
            version: 1
        }),
        session
    );
    for (const version of versions) {
        byEvent.set(idString(version.event), version);
    }
    return byEvent;
};

const plainCertifiedOverride = (override) => ({
    criterion: override.criterion,
    certifiedScore: override.certifiedScore ?? null,
    appeal: override.appeal || null,
    rulingReason: override.rulingReason || null,
    ruledBy: override.ruledBy || null,
    ruledAt: override.ruledAt || null
});

const plainEvaluationSnapshot = (snapshot) => ({
    judge: snapshot.judge,
    evaluation: snapshot.evaluation,
    version: snapshot.version,
    scores: {
        design: snapshot.scores.design,
        execution: snapshot.scores.execution,
        impact: snapshot.scores.impact
    }
});

// Rebuilds the ranking for a new published version from the current
// version's rows: score sets come from the frozen evaluation
// snapshots, existing certified overrides are preserved, and the new
// override is appended to the appellant's row only. Exact ranking
// maths (including tie-breaks) is rankTeams from utils/ranking.js.
export const buildRevisedRankings = (
    current,
    appeal,
    { certifiedScore, reasons, ruledBy, ruledAt }
) => {
    const teams = (current.rankings || []).map((row) => {
        const certifiedOverrides = (row.certifiedOverrides || []).map(
            plainCertifiedOverride
        );
        if (idString(row.registration) === idString(appeal.registration)) {
            certifiedOverrides.push({
                criterion: appeal.criterion,
                certifiedScore,
                appeal: appeal._id,
                rulingReason: reasons,
                ruledBy,
                ruledAt
            });
        }
        return {
            registration: row.registration,
            teamName: row.teamName || null,
            originalCaptain: row.originalCaptain || null,
            members: [...(row.members || [])],
            submissionSequence: row.submissionSequence ?? null,
            submittedAt: row.submittedAt || null,
            scoreSets: (row.evaluations || []).map((snapshot) => ({
                design: snapshot.scores.design,
                execution: snapshot.scores.execution,
                impact: snapshot.scores.impact
            })),
            evaluations: (row.evaluations || []).map(
                plainEvaluationSnapshot
            ),
            certifiedOverrides
        };
    });

    return rankTeams(teams).map((team) => ({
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
};

// Excluded teams carry over to a revised version exactly as published.
export const plainExcludedTeams = (current) =>
    (current.excludedTeams || []).map((row) => ({
        registration: row.registration,
        teamName: row.teamName || null,
        originalCaptain: row.originalCaptain || null,
        members: [...(row.members || [])],
        exclusionReason: row.exclusionReason || null,
        presentCount: row.presentCount ?? null,
        requiredPresentCount: row.requiredPresentCount ?? null,
        submittedRosterSize: row.submittedRosterSize ?? null,
        captainPresent: row.captainPresent ?? null
    }));

export const displayAverages = (row) => ({
    design: row.criterionAverages.design.display,
    execution: row.criterionAverages.execution.display,
    impact: row.criterionAverages.impact.display
});

// How one team's published outcome changed between two versions: a
// different rank, or a different displayed criterion average / total.
export const rankingRowChange = (oldRow, newRow) => {
    const oldAverages = displayAverages(oldRow);
    const newAverages = displayAverages(newRow);
    const displayChanged =
        CRITERIA.some(
            (criterion) => oldAverages[criterion] !== newAverages[criterion]
        ) || oldRow.weightedTotal.display !== newRow.weightedTotal.display;
    return {
        changed: oldRow.rank !== newRow.rank || displayChanged,
        rankChanged: oldRow.rank !== newRow.rank,
        displayChanged,
        oldRank: oldRow.rank,
        newRank: newRow.rank,
        oldTotal: oldRow.weightedTotal.display,
        newTotal: newRow.weightedTotal.display,
        oldCriterionAverages: oldAverages,
        newCriterionAverages: newAverages
    };
};
