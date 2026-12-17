
import User from "../../models/User.js";

const filterUsers = async (req, res) => {
    try {
        const { role } = req.query;

        const allowedRoles = [
            "Admin",
            "Organizer",
            "Participant",
            "Judge"
        ];

        if (!role || !allowedRoles.includes(role)) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid user role."
            });
        }

        const users = await User.find({ role })
            .select("-password")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: users.length,
            users
        });

    } catch (error) {
        console.error("Filter users error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to filter users."
        });
    }
};

export default filterUsers;
