
import TeamInvitation from "../../models/TeamInvitation.js";

const getMyInvitations = async (req, res) => {
    try {
        const invitations = await TeamInvitation.find({
            recipient: req.user._id
        })
            .populate(
                "event",
                "code title format openingTime closingTime isPublished"
            )
            .populate(
                "team",
                "teamName status entryType"
            )
            .populate(
                "sender",
                "name email"
            )
            .sort({ sentAt: -1 });

        return res.status(200).json({
            success: true,
            count: invitations.length,
            invitations
        });

    } catch (error) {
        console.error("Get my invitations error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your invitations."
        });
    }
};

export default getMyInvitations;
