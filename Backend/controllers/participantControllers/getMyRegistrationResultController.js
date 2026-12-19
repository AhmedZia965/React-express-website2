import mongoose from "mongoose";

import Attendance from "../../models/Attendance.js";
import CompetitionResult from "../../models/CompetitionResult.js";
import EventRegistration from "../../models/EventRegistration.js";
import { idString } from "../../utils/evaluations.js";
import {
    loadResultVersions,
    parseVersionParam,
    participantResultDto,
    selectResultVersion,
    sendResultsError
} from "../../utils/results.js";

// The caller's own outcome for one registration, current version by
// default or ?version=N for an earlier published version. Only a member
// of the submitted roster can read it; before publication a member gets
// RESULTS_NOT_PUBLISHED and everyone else a plain not-found, so no
// scores leak early.
const getMyRegistrationResult = async (req, res) => {
    try {
        const { registrationId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(registrationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid registration ID.",
                code: "INVALID_REGISTRATION_ID"
            });
        }
        const requestedVersion = parseVersionParam(req.query.version);
        const userId = idString(req.user._id);

        const published = await CompetitionResult.find({
            $or: [
                { "rankings.registration": registrationId },
                { "excludedTeams.registration": registrationId }
            ]
        }).sort({ version: 1 });

        let isMember = published.some((result) =>
            [...(result.rankings || []), ...(result.excludedTeams || [])]
                .filter(
                    (row) =>
                        idString(row.registration) === registrationId
                )
                .some((row) =>
                    (row.members || []).some(
                        (member) => idString(member) === userId
                    )
                )
        );

        if (!isMember) {
            // No publication snapshot to check against: fall back to the
            // submitted roster frozen on the registration / attendance.
            const registration =
                await EventRegistration.findById(registrationId).select(
                    "event participant captain originalCaptain members originalMembers"
                );
            if (registration) {
                const roster = (
                    registration.originalMembers?.length
                        ? registration.originalMembers
                        : registration.members || []
                ).map((member) => idString(member.participant));
                isMember =
                    roster.includes(userId) ||
                    idString(registration.originalCaptain) === userId;
                if (!isMember) {
                    const attendance = await Attendance.findOne({
                        event: registration.event,
                        "entries.registration": registrationId
                    }).select("entries");
                    const entry = (attendance?.entries || []).find(
                        (candidate) =>
                            idString(candidate.registration) ===
                            registrationId
                    );
                    isMember = (entry?.members || []).some(
                        (member) =>
                            idString(member.participant) === userId
                    );
                }
            }
        }

        if (!isMember) {
            return res.status(404).json({
                success: false,
                message: "Result not found for this registration.",
                code: "RESULT_NOT_FOUND"
            });
        }
        if (published.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Results have not been published for this event.",
                code: "RESULTS_NOT_PUBLISHED"
            });
        }

        const eventId = idString(published[0].event);
        const versions = await loadResultVersions(eventId);
        const result = selectResultVersion(versions, requestedVersion);
        const dto = participantResultDto(result, versions, registrationId);
        if (!dto) {
            return res.status(404).json({
                success: false,
                message: "Result not found for this registration.",
                code: "RESULT_NOT_FOUND"
            });
        }

        return res.status(200).json({ success: true, result: dto });
    } catch (error) {
        return sendResultsError(
            res,
            error,
            "Failed to retrieve your result."
        );
    }
};

export default getMyRegistrationResult;
