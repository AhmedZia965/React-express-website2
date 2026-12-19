import CompetitionResult from "../../models/CompetitionResult.js";
import { idString } from "../../utils/evaluations.js";
import { currentResult } from "../../utils/results.js";

// Public index of competitions whose results have been published.
// Unpublished competitions never appear here.
const getPublicCompetitionResults = async (req, res) => {
    try {
        const versions = await CompetitionResult.find().sort({
            event: 1,
            version: 1
        });

        const byEvent = new Map();
        for (const result of versions) {
            const eventId = idString(result.event);
            if (!byEvent.has(eventId)) byEvent.set(eventId, []);
            byEvent.get(eventId).push(result);
        }

        const competitions = [...byEvent.values()]
            .map((eventVersions) => {
                const current = currentResult(eventVersions);
                const winner = [...(current.rankings || [])].sort(
                    (left, right) => left.rank - right.rank
                )[0];
                return {
                    eventId: idString(current.event),
                    eventCode: current.eventCode,
                    eventTitle: current.eventTitle,
                    currentVersion: current.version,
                    firstPublishedAt: current.firstPublishedAt,
                    publishedAt: current.publishedAt,
                    availableVersions: eventVersions.map(
                        (result) => result.version
                    ),
                    rankedTeamCount: (current.rankings || []).length,
                    excludedTeamCount: (current.excludedTeams || []).length,
                    winner: winner
                        ? {
                              rank: winner.rank,
                              registrationId: idString(winner.registration),
                              teamName: winner.teamName || null,
                              totalScore: winner.weightedTotal.display
                          }
                        : null
                };
            })
            .sort(
                (left, right) =>
                    new Date(right.publishedAt) - new Date(left.publishedAt) ||
                    left.eventCode.localeCompare(right.eventCode)
            );

        return res.status(200).json({
            success: true,
            count: competitions.length,
            competitions
        });
    } catch (error) {
        console.error("Get public competition results error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve published results."
        });
    }
};

export default getPublicCompetitionResults;
