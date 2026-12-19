
import mongoose from "mongoose";

const refundSchema = new mongoose.Schema(
    {
        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
        },

        invoice: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Invoice",
            required: true
        },

        entry: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true
        },

        payment: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Payment",
            default: null
        },

        participant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: Number.isSafeInteger,
                message: "Refund amount must be a whole number."
            }
        },

        transactionId: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100
        },

        normalizedTransactionId: {
            type: String,
            required: true,
            lowercase: true,
            trim: true,
            maxlength: 100
        },

        reason: {
            type: String,
            enum: [
                "VoluntaryWithdrawal",
                "OrganizerWithdrawal",
                "EventCancellation"
            ],
            required: true
        },

        recordedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        recordedAt: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: true
    }
);

// Refund transaction IDs remain globally unique.
refundSchema.index(
    { normalizedTransactionId: 1 },
    { unique: true }
);

refundSchema.index({
    invoice: 1,
    recordedAt: 1
});

refundSchema.index({
    event: 1,
    recordedAt: 1
});

const Refund = mongoose.model("Refund", refundSchema);

export default Refund;
