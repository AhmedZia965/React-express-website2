
import User from "../../models/User.js";

const getJudgeProfile = async (req, res) => {
    try {
        if (req.user.role !== "Judge") {
            return res.status(403).json({
                success: false,
                message: "Only judges can access this profile."
            });
        }

        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Judge account not found."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Judge profile retrieved successfully.",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        console.error("Get judge profile error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve judge profile."
        });
    }
};

export default getJudgeProfile;
