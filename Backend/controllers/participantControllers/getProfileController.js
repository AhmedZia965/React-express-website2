
import User from "../../models/User.js";

const getProfile = async (req, res) => {
    try {
        if (req.user.role !== "Participant") {
            return res.status(403).json({
                success: false,
                message: "Only participants can access this profile."
            });
        }

        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Participant not found."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Profile retrieved successfully.",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                university: user.university,
                division: user.division,
                role: user.role
            }
        });

    } catch (error) {
        console.error("Get profile error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve profile."
        });
    }
};

export default getProfile;
