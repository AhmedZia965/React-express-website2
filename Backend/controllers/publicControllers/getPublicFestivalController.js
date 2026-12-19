import Festival from "../../models/Festival.js";

const getPublicFestival = async (req, res) => {
    try {
        const festival = await Festival.findOne()
            .select("name startDate endDate");

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured yet."
            });
        }

        return res.status(200).json({
            success: true,
            festival
        });

    } catch (error) {
        console.error("Get public festival error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve festival information."
        });
    }
};

export default getPublicFestival;