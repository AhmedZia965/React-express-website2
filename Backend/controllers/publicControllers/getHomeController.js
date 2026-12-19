
import Festival from "../../models/Festival.js";
import Event from "../../models/Event.js";

const getHome = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const currentTime = festival.festivalClock;

        const publishedEvents = await Event.find({
            isPublished: true,
            isCancelled: { $ne: true }
        }).select(
            "code title format fee openingTime closingTime"
        );

        const nextDeadlines = publishedEvents
            .filter(event => event.closingTime > currentTime)
            .sort((a, b) => {
                const closingDifference =
                    new Date(a.closingTime) - new Date(b.closingTime);

                if (closingDifference !== 0) {
                    return closingDifference;
                }

                return a.code.localeCompare(b.code);
            })
            .slice(0, 3)
            .map(event => ({
                _id: event._id,
                code: event.code,
                title: event.title,
                format: event.format,
                fee: event.fee,
                closingTime: event.closingTime
            }));

        return res.status(200).json({
            success: true,
            home: {
                festivalName: festival.name,
                startDate: festival.startDate,
                endDate: festival.endDate,
                festivalClock: currentTime,
                profileId: "P15",
                totalPublishedEvents: publishedEvents.length,
                nextDeadlines
            }
        });

    } catch (error) {
        console.error("Get home data error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve home page data."
        });
    }
};

export default getHome;
