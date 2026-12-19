import mongoose from "mongoose";

import Event from "../../models/Event.js";
import { idString } from "../../utils/evaluations.js";
import {
    currentResult,
    loadResultsContext,
    publicResultDto,
    resultVersionSummary,
    resultsStateDto,
    sendResultsError
} from "../../utils/results.js";

// Organizer results view for one owned event: readiness (counts and
// blockers only, never unpublished scores), the current published
// version when there is one, and every published version's summary.
const getOrganizerCompetitionResults = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "A valid event ID is required.",
                code: "INVALID_EVENT_ID"
            });
        }

        const event = await Event.findOne({
            _id: req.params.id,
            organizer: req.user._id
        });
        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found or you do not own this event.",
                code: "NOT_FOUND"
            });
        }

        const context = await loadResultsContext(event);
        const current = currentResult(context.versions);
        const currentDto = current
            ? publicResultDto(current, context.versions)
            : null;

        return res.status(200).json({
            success: true,
            result: currentDto,
            results: {
                eventId: idString(event),
                eventCode: event.code,
                eventTitle: event.title,
                format: event.format,
                ...resultsStateDto(event, context),
                current: currentDto,
                versions: context.versions.map(resultVersionSummary)
            }
        });
    } catch (error) {
        return sendResultsError(
            res,
            error,
            "Failed to retrieve competition results."
        );
    }
};

export default getOrganizerCompetitionResults;
