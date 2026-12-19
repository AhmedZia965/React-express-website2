
import mongoose from "mongoose";

const entryMemberSchema = new mongoose.Schema(
    {
        participant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        division: {
            type: String,
            enum: ["A", "B", "C"],
            required: true
        }
    },
    { _id: false }
);

const eventRegistrationSchema = new mongoose.Schema(
    {
        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
        },

        entryType: {
            type: String,
            enum: ["Individual", "Team"],
            default: "Individual",
            required: true
        },

        teamName: {
            type: String,
            trim: true,
            default: null
        },

        originalTeamName: {
            type: String,
            trim: true,
            default: null
        },

        // Individual participant or team captain
        participant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        captain: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        members: {
            type: [entryMemberSchema],
            default: []
        },

        originalMembers: {
            type: [entryMemberSchema],
            default: []
        },

        originalCaptain: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        rosterLocked: {
            type: Boolean,
            default: false
        },

        // Division recorded when the entry is submitted
        submissionDivision: {
            type: String,
            enum: ["A", "B", "C"],
            default: null
        },

        submissionSequence: {
            type: Number,
            default: null
        },

        registrationDate: {
            type: Date,
            default: Date.now
        },

        submittedAt: {
            type: Date,
            default: Date.now
        },

        confirmedAt: {
            type: Date,
            default: null
        },

        status: {
            type: String,
            enum: ["Draft", "Waiting", "Confirmed", "Withdrawn", "Expired"],
            default: "Confirmed"
        },

        withdrawnAt: {
            type: Date,
            default: null
        },

        withdrawalReason: {
            type: String,
            trim: true,
            default: null
        },

        // Who/what caused the withdrawal; distinguishes an identical
        // retry from a different operation on an already-withdrawn entry.
        withdrawalType: {
            type: String,
            enum: ["Voluntary", "Organizer", "EventCancellation", null],
            default: null
        },

        expiredAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

eventRegistrationSchema.index({ event: 1, status: 1 });
eventRegistrationSchema.index({ event: 1, participant: 1 });
eventRegistrationSchema.index({ "members.participant": 1, status: 1 });

const EventRegistration = mongoose.model(
    "EventRegistration",
    eventRegistrationSchema
);

export default EventRegistration;
