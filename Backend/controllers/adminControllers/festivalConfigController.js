
import Festival from "../../models/Festival.js";

const getFestivalConfig = async (req, res) => {
    try {
        const festival = await Festival.findOne();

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
        console.error("Get festival config error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve festival configuration."
        });
    }
};

const updateFestivalConfig = async (req, res) => {
    try {
        const { name, startDate, endDate } = req.body;

        if (
            typeof name !== "string" ||
            !name.trim() ||
            !startDate ||
            !endDate
        ) {
            return res.status(400).json({
                success: false,
                message: "Festival name, start date and end date are required."
            });
        }

        const start = new Date(startDate);
        const end = new Date(endDate);

        if (
            Number.isNaN(start.getTime()) ||
            Number.isNaN(end.getTime())
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid festival dates."
            });
        }

        const dateParts = (date) => {
            return new Intl.DateTimeFormat("en-CA", {
                timeZone: "Asia/Karachi",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).format(date);
        };

        const startDay = dateParts(start);
        const endDay = dateParts(end);

        const startMidnight = new Date(`${startDay}T00:00:00+05:00`);
        const endMidnight = new Date(`${endDay}T00:00:00+05:00`);

        const difference = Math.round(
            (endMidnight.getTime() - startMidnight.getTime()) /
            (24 * 60 * 60 * 1000)
        );

        if (difference !== 2) {
            return res.status(400).json({
                success: false,
                message: "The festival must run for exactly three consecutive days."
            });
        }

        const festival = await Festival.findOne();

        if (festival) {
            const datesChanged =
                dateParts(festival.startDate) !== startDay ||
                dateParts(festival.endDate) !== endDay;

            if (festival.datesLocked && datesChanged) {
                return res.status(400).json({
                    success: false,
                    message: "Festival dates cannot be changed after the first event is published."
                });
            }

            festival.name = name.trim();
            festival.startDate = start;
            festival.endDate = end;

            await festival.save();
        } else {
            await Festival.create({
                name: name.trim(),
                startDate: start,
                endDate: end,
                festivalClock: start,
                configuredBy: req.user._id
            });
        }

        const updatedFestival = await Festival.findOne();

        return res.status(200).json({
            success: true,
            message: "Festival configuration saved successfully.",
            festival: updatedFestival
        });

    } catch (error) {
        console.error("Festival configuration error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to save festival configuration."
        });
    }
};

export { getFestivalConfig, updateFestivalConfig };
