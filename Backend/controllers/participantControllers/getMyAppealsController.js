import Appeal from "../../models/Appeal.js";
import { idString } from "../../utils/evaluations.js";
import {
    appealDto,
    loadCurrentResultsByEvent,
    sendAppealError
} from "../../utils/appeals.js";

// Appeals the caller submitted or whose submitted-roster snapshot
// includes the caller. Other participants' appeals (and grounds) are
// never listed.
const getMyAppeals = async (req, res) => {
    try {
        const appeals = await Appeal.find({
            $or: [
                { appellant: req.user._id },
                { members: req.user._id }
            ]
        }).sort({ submittedAt: -1 });

        const currentByEvent = await loadCurrentResultsByEvent(
            appeals.map((appeal) => appeal.event)
        );

        const formatted = appeals.map((appeal) =>
            appealDto(appeal, {
                current: currentByEvent.get(idString(appeal.event)) || null
            })
        );

        return res.status(200).json({
            success: true,
            count: formatted.length,
            appeals: formatted
        });
    } catch (error) {
        return sendAppealError(res, error, "Failed to retrieve appeals.");
    }
};

export default getMyAppeals;
