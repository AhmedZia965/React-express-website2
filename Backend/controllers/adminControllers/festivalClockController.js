
import Festival from "../../models/Festival.js";

const getFestivalClock = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        return res.status(200).json({
            success: true,
            festivalClock: festival.festivalClock
        });

    } catch (error) {
        console.error("Get festival clock error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve festival clock."
        });
    }
};

const advanceFestivalClock = async (req, res) => {
    try {
        const { festivalClock } = req.body;

        if (!festivalClock) {
            return res.status(400).json({
                success: false,
                message: "Please provide the new festival clock time."
            });
        }

        const newClock = new Date(festivalClock);

        if (Number.isNaN(newClock.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid festival clock time."
            });
        }

        if (newClock.getSeconds() !== 0 || newClock.getMilliseconds() !== 0) {
            return res.status(400).json({
                success: false,
                message: "Festival clock must use minute precision."
            });
        }

        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        if (newClock <= festival.festivalClock) {
            return res.status(400).json({
                success: false,
                message: "Festival clock can only move forward."
            });
        }

        festival.festivalClock = newClock;

        await festival.save();

        return res.status(200).json({
            success: true,
            message: "Festival clock advanced successfully.",
            festivalClock: festival.festivalClock
        });

    } catch (error) {
        console.error("Advance festival clock error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to advance festival clock."
        });
    }
};

export { getFestivalClock, advanceFestivalClock };
