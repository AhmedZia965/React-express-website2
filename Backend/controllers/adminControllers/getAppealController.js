import mongoose from "mongoose";

import Appeal from "../../models/Appeal.js";
import {
    appealDto,
    appealWindowDto,
    loadFestivalClock,
    sendAppealError
} from "../../utils/appeals.js";
import {
    currentResult,
    loadResultVersions,
    publicResultDto
} from "../../utils/results.js";

// One appeal for the admin workspace, with the current published
// results version it would be ruled against and its appeal window.
const getAppeal = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.appealId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid appeal ID.",
                code: "INVALID_APPEAL_ID"
            });
        }

        const appeal = await Appeal.findById(req.params.appealId).populate(
            "appellant",
            "name email"
        );
        if (!appeal) {
            return res.status(404).json({
                success: false,
                message: "Appeal not found.",
                code: "APPEAL_NOT_FOUND"
            });
        }

        const [versions, festivalTime] = await Promise.all([
            loadResultVersions(appeal.event),
            loadFestivalClock()
        ]);
        const current = currentResult(versions);

        return res.status(200).json({
            success: true,
            appeal: appealDto(appeal, {
                appellant: appeal.appellant,
                current,
                admin: true
            }),
            currentResult: current
                ? publicResultDto(current, versions)
                : null,
            appealWindow: appealWindowDto(
                appeal.firstPublishedAt,
                appeal.appealWindowEndsAt,
                festivalTime
            )
        });
    } catch (error) {
        return sendAppealError(res, error, "Failed to retrieve appeal.");
    }
};

export default getAppeal;
