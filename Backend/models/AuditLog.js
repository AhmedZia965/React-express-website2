
import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema(
    {
        actorType: {
            type: String,
            enum: ["User", "System"],
            required: true
        },

        actor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        actorLabel: {
            type: String,
            default: null
        },

        action: {
            type: String,
            required: true,
            trim: true
        },

        entityType: {
            type: String,
            enum: [
                "Event",
                "EventRegistration",
                "Invoice",
                "Payment",
                "Refund",
                "TeamInvitation",
                "Evaluation",
                "CompetitionResult",
                "Appeal",
                "Attendance",
                "EventCancellation",
                "Venue",
                "Festival"
            ],
            required: true
        },

        entity: {
            type: mongoose.Schema.Types.ObjectId,
            required: true
        },

        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            default: null
        },

        occurredAt: {
            type: Date,
            required: true
        },

        before: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        },

        after: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        },

        details: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        }
    },
    {
        timestamps: true
    }
);

auditLogSchema.index({
    event: 1,
    occurredAt: -1
});

auditLogSchema.index({
    entityType: 1,
    entity: 1,
    occurredAt: -1
});

// Section 11 admin audit trail: joint event+action filtering and the
// action / actor-type catalogues, newest first.
auditLogSchema.index({
    event: 1,
    action: 1,
    occurredAt: -1
});

auditLogSchema.index({
    action: 1,
    occurredAt: -1
});

auditLogSchema.index({
    actorType: 1,
    occurredAt: -1
});

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

export default AuditLog;
