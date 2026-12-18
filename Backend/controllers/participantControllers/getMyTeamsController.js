
import EventRegistration from "../../models/EventRegistration.js";

const getMyTeams = async (req, res) => {
    try {
        const teams = await EventRegistration.find({
            entryType: "Team",
            status: { $in: ["Draft", "Waiting", "Confirmed"] },
            $or: [
                { captain: req.user._id },
                { "members.participant": req.user._id }
            ]
        })
            .populate(
                "event",
                "code title description format capacity openingTime closingTime isPublished"
            )
            .populate("captain", "name email division")
            .populate("members.participant", "name email division")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: teams.length,
            teams
        });

    } catch (error) {
        console.error("Get my teams error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your teams."
        });
    }
};

export default getMyTeams;
