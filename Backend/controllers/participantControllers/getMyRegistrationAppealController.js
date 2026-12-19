import mongoose from "mongoose";

import {
    appealDto,
    appealResultSummary,
    appealWindowDto,
    assessCanAppeal,
    loadFestivalClock,
    loadRegistrationAppealContext,
    sendAppealError
} from "../../utils/appeals.js";

// The appeal view for one of the caller's registrations: any appeal
// already submitted, the appeal window, whether the caller may appeal
// now and their current published outcome. Members only (everyone else
// gets a plain not-found), and useful before publication too, when the
// result is null and the window has not opened.
const getMyRegistrationAppeal = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.registrationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid registration ID.",
                code: "INVALID_REGISTRATION_ID"
            });
        }

        const [context, festivalTime] = await Promise.all([
            loadRegistrationAppealContext(
                req.params.registrationId,
                req.user._id
            ),
            loadFestivalClock()
        ]);
        if (!context || !context.isMember) {
            return res.status(404).json({
                success: false,
                message: "Registration not found.",
                code: "NOT_FOUND"
            });
        }

        const firstPublishedAt =
            context.current?.firstPublishedAt ||
            context.appeal?.firstPublishedAt ||
            null;
        const assessment = assessCanAppeal(context, festivalTime);

        return res.status(200).json({
            success: true,
            appeal: context.appeal
                ? appealDto(context.appeal, { current: context.current })
                : null,
            appealWindow: appealWindowDto(
                firstPublishedAt,
                context.appeal?.appealWindowEndsAt || null,
                festivalTime
            ),
            canAppeal: assessment.canAppeal,
            canAppealReason: assessment.canAppealReason,
            canAppealReasonCode: assessment.canAppealReasonCode,
            isRecordedCaptain: context.isRecordedCaptain,
            result: appealResultSummary(context)
        });
    } catch (error) {
        return sendAppealError(
            res,
            error,
            "Failed to retrieve appeal status."
        );
    }
};

export default getMyRegistrationAppeal;
