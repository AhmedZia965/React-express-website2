
import Venue from "../../models/Venue.js";
import {
    loadVenueAllocations,
    formatVenueWithAllocations
} from "../../utils/venueAllocations.js";

const getVenues = async (req, res) => {
    try {
        const venues = await Venue.find().sort({ code: 1 });
        const allocations = await loadVenueAllocations(venues.map((v) => v._id));

        return res.status(200).json({
            success: true,
            count: venues.length,
            venues: venues.map((venue) =>
                formatVenueWithAllocations(venue, allocations.get(String(venue._id)) || []))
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
