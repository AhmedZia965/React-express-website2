import CompetitionResult from "../../models/CompetitionResult.js";
import { idString } from "../../utils/evaluations.js";
import {
    currentResult,
    loadResultVersions,
    participantResultDto
} from "../../utils/results.js";

// The caller's own published results: one current-version outcome per
// competition whose submitted roster they were on. No other team's
// roster or scores are included.
const getMyResults = async (req, res) => {
    try {
        const memberships = await CompetitionResult.find({
            $or: [
                { "rankings.members": req.user._id },
                { "excludedTeams.members": req.user._id }
            ]
        }).select("event rankings.registration rankings.members excludedTeams.registration excludedTeams.members");

        const registrationByEvent = new Map();
        for (const result of memberships) {
            for (const row of [
                ...(result.rankings || []),
                ...(result.excludedTeams || [])
            ]) {
                if (
                    (row.members || []).some(
                        (member) =>
                            idString(member) === idString(req.user._id)
                    )
                ) {
                    registrationByEvent.set(
                        idString(result.event),
                        row.registration
                    );
                }
            }
        }

        const results = [];
        for (const [eventId, registrationId] of registrationByEvent) {
            const versions = await loadResultVersions(eventId);
            const current = currentResult(versions);
            if (!current) continue;
            const dto = participantResultDto(
                current,
                versions,
                registrationId
            );
            if (dto) results.push(dto);
        }
        results.sort(
            (left, right) =>
                new Date(right.publishedAt) - new Date(left.publishedAt) ||
                left.eventCode.localeCompare(right.eventCode)
        );

        return res.status(200).json({
            success: true,
            count: results.length,
            results
        });
    } catch (error) {
        console.error("Get my results error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your results."
        });
    }
};

export default getMyResults;
