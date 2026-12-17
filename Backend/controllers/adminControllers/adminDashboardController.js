
import User from "../../models/User.js";
import Event from "../../models/Event.js";
import Festival from "../../models/Festival.js";

const getAdminDashboard = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        const clock = festival.festivalClock;

        const [
            totalAdmins,
            totalOrganizers,
            totalParticipants,
            totalJudges,
            totalPublishedEvents
        ] = await Promise.all([
            User.countDocuments({ role: "Admin" }),
            User.countDocuments({ role: "Organizer" }),
            User.countDocuments({ role: "Participant" }),
            User.countDocuments({ role: "Judge" }),
            Event.countDocuments({ isPublished: true })
        ]);

        const upcomingEvents = await Event.countDocuments({
            isPublished: true,
            openingTime: { $gt: clock }
        });

        const openEvents = await Event.countDocuments({
            isPublished: true,
            openingTime: { $lte: clock },
            closingTime: { $gt: clock }
        });

        const closedEvents = await Event.countDocuments({
            isPublished: true,
            closingTime: { $lte: clock }
        });

        return res.status(200).json({
            success: true,
            dashboard: {
                users: {
                    admins: totalAdmins,
                    organizers: totalOrganizers,
                    participants: totalParticipants,
                    judges: totalJudges
                },
                events: {
                    totalPublished: totalPublishedEvents,
                    upcoming: upcomingEvents,
                    open: openEvents,
                    closed: closedEvents
                },
                festivalClock: clock
            }
        });

    } catch (error) {
        console.error("Admin dashboard error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve dashboard statistics."
        });
    }
};

export default getAdminDashboard;
