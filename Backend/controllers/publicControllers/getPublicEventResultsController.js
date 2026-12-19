import mongoose from "mongoose";

import {
    loadResultVersions,
    parseVersionParam,
    publicResultDto,
    selectResultVersion,
    sendResultsError
} from "../../utils/results.js";

// One competition's published results, current version by default or a
// specific earlier version with ?version=N. Before publication this is
// a plain 404: no scores, averages or rankings are ever exposed early.
const getPublicEventResults = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID.",
                code: "INVALID_EVENT_ID"
            });
        }
        const requestedVersion = parseVersionParam(req.query.version);

        const versions = await loadResultVersions(req.params.id);
        if (versions.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Results have not been published for this event.",
                code: "RESULTS_NOT_PUBLISHED"
            });
        }

        const result = selectResultVersion(versions, requestedVersion);
        return res.status(200).json({
            success: true,
            result: publicResultDto(result, versions)
        });
    } catch (error) {
        return sendResultsError(
            res,
            error,
            "Failed to retrieve published results."
        );
    }
};

export default getPublicEventResults;
