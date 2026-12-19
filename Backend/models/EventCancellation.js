
import mongoose from "mongoose";

const eventCancellationSchema = new mongoose.Schema(
    {
        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true,
            unique: true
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

        description: {
            type: String,
            default: ""
        },

        format: {
            type: String,
            enum: ["Workshop", "Competition"],
            required: true
        },

        reason: {
            type: String,
            required: true,
            trim: true,
            minlength: 5,
            maxlength: 500
        },

        cancelledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        cancelledAt: {
            type: Date,
            required: true
        },

        scheduleSnapshot: {
            festivalDay: {
                type: String,
                default: null
            },

            venue: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Venue",
                default: null
            },

            venueCode: {
                type: String,
                default: null
            },

            venueName: {
                type: String,
                default: null
            },

            sessionStart: {
                type: Date,
                default: null
            },

            sessionEnd: {
                type: Date,
                default: null
            },

            scheduleVersion: {
                type: Number,
                default: null
            }
        },

        assignedJudges: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User"
            }
        ],

        affectedEntries: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    {
        timestamps: true
    }
);

eventCancellationSchema.index({
    cancelledAt: -1
});

const EventCancellation = mongoose.model(
    "EventCancellation",
    eventCancellationSchema
);

export default EventCancellation;
