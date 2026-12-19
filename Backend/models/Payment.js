
import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
    {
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

        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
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
                message: "Payment amount must be a whole number of rupees."
            }
        },

        reference: {
            type: String,
            required: true,
            trim: true
        },

        // Lowercase normalized reference for festival-wide uniqueness.
        normalizedReference: {
            type: String,
            required: true,
            lowercase: true,
            trim: true
        },

        status: {
            type: String,
            enum: ["Pending", "Verified", "Rejected", "Voided"],
            default: "Pending"
        },

        submittedAt: {
            type: Date,
            required: true
        },

        reviewedAt: {
            type: Date,
            default: null
        },

        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        rejectionReason: {
            type: String,
            trim: true,
            default: null
        },

        voidedAt: {
            type: Date,
            default: null
        },

        voidedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        voidReason: {
            type: String,
            enum: [
                "VoluntaryWithdrawal",
                "OrganizerWithdrawal",
                "EventCancellation",
                null
            ],
            default: null
        }
    },
    {
        timestamps: true
    }
);

// One pending payment submission per invoice.
paymentSchema.index(
    { invoice: 1, status: 1 },
    {
        unique: true,
        partialFilterExpression: {
            status: "Pending"
        }
    }
);

// Payment references remain reserved even after rejection or voiding.
paymentSchema.index(
    { normalizedReference: 1 },
    { unique: true }
);

paymentSchema.index({ event: 1, status: 1 });
paymentSchema.index({ entry: 1, submittedAt: -1 });

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
