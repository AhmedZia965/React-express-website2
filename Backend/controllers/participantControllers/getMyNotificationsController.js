
import Notification from "../../models/Notification.js";

const getMyNotifications = async (req, res) => {
    try {
        const notifications = await Notification.find({
            recipient: req.user._id
        })
            .populate("actor", "name email")
            .populate("event", "code title format")
            .sort({ occurredAt: -1 });

        const unreadCount = await Notification.countDocuments({
            recipient: req.user._id,
            isRead: false
        });

        return res.status(200).json({
            success: true,
            count: notifications.length,
            unreadCount,
            notifications
        });

    } catch (error) {
        console.error("Get my notifications error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your notifications."
        });
    }
};

export default getMyNotifications;
