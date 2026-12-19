import Venue from "../../models/Venue.js";

// Public venue list so visitors can browse/filter the programme by venue,
// including venues with no scheduled events yet.
const getPublicVenues = async (req, res) => {
    try {
        const venues = await Venue.find()
            .select("code name capacity")
            .sort({ code: 1 });
        return res.status(200).json({
            success: true,
            count: venues.length,
            venues: venues.map((venue) => ({
                _id: venue._id,
                id: venue._id,
                code: venue.code,
                name: venue.name,
                capacity: venue.capacity
            }))
        });
    } catch (error) {
        console.error("Get public venues error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve venues."
        });
    }
};

export default getPublicVenues;
