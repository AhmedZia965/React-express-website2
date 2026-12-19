import Festival from "../../models/Festival.js";

const getPublicFestival = async (req, res) => {
    try {
        const festival = await Festival.findOne()
            .select("name startDate endDate festivalClock");

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured yet."
            });
        }

        const days = [0, 1, 2].map((offset) => {
            const date = new Date(festival.startDate);
            date.setUTCDate(date.getUTCDate() + offset);
            return { day: offset + 1, date };
        });

        return res.status(200).json({
            success: true,
            festival: {
                name: festival.name,
                startDate: festival.startDate,
                endDate: festival.endDate,
                festivalClock: festival.festivalClock,
                days
            }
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