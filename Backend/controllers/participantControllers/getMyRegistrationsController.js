
import EventRegistration from "../../models/EventRegistration.js";

const getMyRegistrations = async (req, res) => {
    try {
        const registrations = await EventRegistration.find({
            $or: [
                { participant: req.user._id },
                { "members.participant": req.user._id },
                { originalCaptain: req.user._id },
                { "originalMembers.participant": req.user._id }
            ]
        })
            .populate({
                path: "event",
                select: "code title description format capacity fee openingTime closingTime isPublished festivalDay venue sessionStart sessionEnd isScheduled",
                populate: {
                    path: "venue",
                    select: "code name capacity"
                }
            })
            .populate(
                "participant",
                "name email division"
            )
            .populate(
                "captain",
                "name email division"
            )
            .populate(
                "members.participant",
                "name email division"
            )
            .populate(
                "originalCaptain",
                "name email division"
            )
            .populate(
                "originalMembers.participant",
                "name email division"
            )
            .sort({ submittedAt: -1, registrationDate: -1 });

        // Only confirmed entries consume the five-entry allowance.
        const confirmedEntries = await EventRegistration.countDocuments({
            status: "Confirmed",
            $or: [
                { participant: req.user._id },
                { "members.participant": req.user._id }
            ]
        });

        const remainingAllowance = Math.max(0, 5 - confirmedEntries);

        return res.status(200).json({
            success: true,
            count: registrations.length,
            allowance: {
                maximum: 5,
                confirmed: confirmedEntries,
                remaining: remainingAllowance
            },
            registrations
        });

    } catch (error) {
        console.error("Get my registrations error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your registrations."
        });
    }
};

export default getMyRegistrations;
