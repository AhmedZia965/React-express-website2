
import User from "../../models/User.js";

const updateProfile = async (req, res) => {
    try {
        if (req.user.role !== "Participant") {
            return res.status(403).json({
                success: false,
                message: "Only participants can update this profile."
            });
        }

        const { name, university } = req.body;

        if (
            typeof name !== "string" ||
            typeof university !== "string" ||
            !name.trim() ||
            !university.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Name and university are required."
            });
        }

        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Participant not found."
            });
        }

        user.name = name.trim();
        user.university = university.trim();

        await user.save();

        return res.status(200).json({
            success: true,
            message: "Profile updated successfully.",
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
        console.error("Update profile error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update profile."
        });
    }
};

export default updateProfile;
