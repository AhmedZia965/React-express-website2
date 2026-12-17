
import User from "../../models/User.js";

const searchUsers = async (req, res) => {
    try {
        const search = req.query.search?.trim();

        if (!search) {
            return res.status(400).json({
                success: false,
                message: "Please provide a search term."
            });
        }

        const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        const users = await User.find({
            $or: [
                { name: { $regex: escapedSearch, $options: "i" } },
                { email: { $regex: escapedSearch, $options: "i" } }
            ]
        })
            .select("-password")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: users.length,
            users
        });

    } catch (error) {
        console.error("Search users error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to search users."
        });
    }
};

export default searchUsers;
