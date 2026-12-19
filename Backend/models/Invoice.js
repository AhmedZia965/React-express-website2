
import mongoose from "mongoose";

const invoiceSchema = new mongoose.Schema(
    {
        entry: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true,
            unique: true
        },

        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
        },

        eventCode: {
            type: String,
            required: true,
            uppercase: true,
            trim: true
        },

        eventTitle: {
            type: String,
            required: true,
            trim: true
        },

        entryType: {
            type: String,
            enum: ["Individual", "Team"],
            required: true
        },

        teamName: {
            type: String,
            trim: true,
            default: null
        },

        // Permanent snapshot of everyone entitled to this statement.
        participants: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                required: true
            }
        ],

        // Participant or original team captain authorized to submit payment.
        paymentAuthorizedUser: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        originalFee: {
            type: Number,
            required: true,
            min: 0
        },

        discountPercentage: {
            type: Number,
            enum: [0, 20],
            required: true
        },

        discountAmount: {
            type: Number,
            required: true,
            min: 0
        },

        amountDue: {
            type: Number,
            required: true,
            min: 0
        },

        amountPaid: {
            type: Number,
            default: 0,
            min: 0
        },

        balanceDue: {
            type: Number,
            required: true,
            min: 0
        },

        status: {
            type: String,
            enum: ["Unpaid", "PartiallyPaid", "Paid", "Voided"],
            default: "Unpaid"
        },

        // Total amount the participant is entitled to receive as a refund.
        refundEntitlement: {
            type: Number,
            default: 0,
            min: 0
        },

        // Total refund installments already recorded.
        refundPaid: {
            type: Number,
            default: 0,
            min: 0
        },

        // Remaining refundable amount.
        refundDue: {
            type: Number,
            default: 0,
            min: 0
        },

        refundPercentage: {
            type: Number,
            enum: [0, 90, 100],
            default: 0
        },

        isVoided: {
            type: Boolean,
            default: false
        },

        voidedAt: {
            type: Date,
            default: null
        },

        voidReason: {
            type: String,
            trim: true,
            default: null
        },

        confirmedAt: {
            type: Date,
            required: true
        },

        issuedAt: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: true
    }
);

invoiceSchema.index({ participants: 1, issuedAt: -1 });

const Invoice = mongoose.model("Invoice", invoiceSchema);

export default Invoice;
