
import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
    {
        // Participant receiving the notification
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // User who performed the action, when applicable
        actor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        // Related event
        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            default: null
        },

        // Related registration or team entry
        entry: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            default: null
        },

        // Related invitation
        invitation: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "TeamInvitation",
            default: null
        },

        // Preserve event and team details for notification history
        eventCode: {
            type: String,
            uppercase: true,
            trim: true,
            default: null
        },

        teamName: {
            type: String,
            trim: true,
            default: null
        },

        action: {
            type: String,
            enum: [
                "EntrySubmitted",
                "EntryConfirmed",
                "EntryWaitlisted",
                "EntryPromoted",
                "EntryWithdrawn",
                "EntryExpired",
                "WaitingListExpired",
                "InvitationReceived",
                "InvitationRevoked",
                "InvitationAccepted",
                "InvitationDeclined",
                "InvitationExpired",
                "TeamMemberLeft",
                "CaptainTransferred",
                "EventScheduled",
                "EventRescheduled",
                "PaymentSubmitted",
                "PaymentVerified",
                "PaymentRejected",
                "PaymentVoided",
                "RefundRecorded",
                "RefundEntitlementUpdated",
                "EventCancelled",
                "ResultsPublished",
                "AppealRuled",
                "ResultsRevised"
            ],
            required: true
        },

        title: {
            type: String,
            required: true,
            trim: true
        },

        message: {
            type: String,
            required: true,
            trim: true
        },

        // Additional information about the action
        details: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },

        // Notification read status
        isRead: {
            type: Boolean,
            default: false
        },

        readAt: {
            type: Date,
            default: null
        },

        occurredAt: {
            type: Date,
            default: Date.now
        },

        // Helps prevent duplicate notifications during retries
        notificationKey: {
            type: String,
            unique: true,
            sparse: true
        }
    },
    { timestamps: true }
);

// Efficiently retrieve a participant's notifications.
notificationSchema.index({
    recipient: 1,
    createdAt: -1
});

// Efficiently retrieve unread notifications.
notificationSchema.index({
    recipient: 1,
    isRead: 1
});

const Notification = mongoose.model(
    "Notification",
    notificationSchema
);

export default Notification;
