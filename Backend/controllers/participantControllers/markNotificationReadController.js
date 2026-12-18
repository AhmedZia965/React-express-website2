
import mongoose from "mongoose";

import Notification from "../../models/Notification.js";
import Festival from "../../models/Festival.js";

const markNotificationRead = async (req, res) => {
    try {
        const { notificationId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(notificationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID."
            });
        }

        const notification = await Notification.findOne({
            _id: notificationId,
            recipient: req.user._id
        });

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found."
            });
        }

        if (!notification.isRead) {
            const festival = await Festival.findOne();

            if (!festival) {
                return res.status(404).json({
                    success: false,
                    message: "Festival has not been configured."
                });
            }

            notification.isRead = true;
            notification.readAt = festival.festivalClock;

            await notification.save();
        }

        return res.status(200).json({
            success: true,
            message: "Notification marked as read.",
            notification
        });

    } catch (error) {
        console.error("Mark notification read error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update notification."
        });
    }
};

export default markNotificationRead;
