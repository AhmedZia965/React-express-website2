
import Venue from "../../models/Venue.js";

const getVenues = async (req, res) => {
    try {
        const venues = await Venue.find().sort({ code: 1 });

        return res.status(200).json({
            success: true,
            count: venues.length,
            venues
        });

    } catch (error) {
        console.error("Get venues error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve venues."
        });
    }
};

export default getVenues;
