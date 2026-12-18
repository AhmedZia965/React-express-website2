
import mongoose from "mongoose";

const teamInvitationSchema = new mongoose.Schema(
    {
        // Competition associated with the invitation
        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
        },

        // Draft or submitted team entry
        team: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true
        },

        // Competition code snapshot
        eventCode: {
            type: String,
            required: true,
            uppercase: true,
            trim: true
        },

        // Team name snapshot
        teamName: {
            type: String,
            required: true,
            trim: true
        },

        // Captain who sent the invitation
        sender: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // Registered participant receiving the invitation
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // Email snapshot for invitation history
        recipientEmail: {
            type: String,
            required: true,
            lowercase: true,
            trim: true
        },

        sentAt: {
            type: Date,
            default: Date.now
        },

        status: {
            type: String,
            enum: [
                "Pending",
                "Accepted",
                "Declined",
                "Revoked",
                "Expired"
            ],
            default: "Pending"
        },

        respondedAt: {
            type: Date,
            default: null
        },

        revokedAt: {
            type: Date,
            default: null
        },

        expiredAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

// Prevent duplicate outstanding invitations
// for the same participant and team.
teamInvitationSchema.index(
    { team: 1, recipient: 1 },
    {
        unique: true,
        partialFilterExpression: {
            status: "Pending"
        }
    }
);

// Retrieve invitations received by a participant.
teamInvitationSchema.index({
    recipient: 1,
    sentAt: -1
});

// Retrieve invitations sent by a captain.
teamInvitationSchema.index({
    sender: 1,
    sentAt: -1
});

const TeamInvitation = mongoose.model(
    "TeamInvitation",
    teamInvitationSchema
);

export default TeamInvitation;
