import Venue from "../../models/Venue.js";
import User from "../../models/User.js";

const getSchedulingOptions = async (req, res) => {
    try {
        const venues = await Venue.find()
            .select("code name capacity")
            .sort({ code: 1 });

        const judges = await User.find({ role: "Judge" })
            .select("name email")
            .sort({ name: 1 });

        return res.status(200).json({
            success: true,
            venues,
            judges
        });

    } catch (error) {
        console.error("Get Scheduling Options Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve scheduling options."
        });
    }
};

export default getSchedulingOptions;