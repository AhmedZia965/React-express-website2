
import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: true,
            unique: true,
            uppercase: true,
            trim: true,
            immutable: true,
            match: /^[A-Z0-9]+$/
        },

        title: {
            type: String,
            required: true,
            trim: true
        },

        description: {
            type: String,
            required: true,
            trim: true
        },

        format: {
            type: String,
            enum: ["Workshop", "Competition"],
            required: true
        },

        capacity: {
            type: Number,
            required: true,
            min: 1,
            max: 24,
            validate: {
                validator: Number.isInteger,
                message: "Capacity must be a whole number."
            }
        },

        fee: {
            type: Number,
            required: true,
            min: 0,
            max: 5000,
            validate: {
                validator: Number.isInteger,
                message: "Fee must be a whole number."
            }
        },

        openingTime: {
            type: Date,
            required: true
        },

        closingTime: {
            type: Date,
            required: true,
            validate: {
                validator: function (value) {
                    return value > this.openingTime;
                },
                message: "Closing time must be after opening time."
            }
        },

        organizer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        isPublished: {
            type: Boolean,
            default: false
        },

        // Permanent cancellation state.
        isCancelled: {
            type: Boolean,
            default: false
        },

        cancelledAt: {
            type: Date,
            default: null
        },

        cancellation: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventCancellation",
            default: null
        },

        // Festival scheduling
        festivalDay: {
            type: Number,
            min: 1,
            max: 3,
            validate: {
                validator: function (value) {
                    return value === null || Number.isInteger(value);
                },
                message: "Festival day must be a whole number."
            },
            default: null
        },

        venue: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Venue",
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

        isScheduled: {
            type: Boolean,
            default: false
        },

        scheduleVersion: {
            type: Number,
            default: 0
        },

        // Optimistic-concurrency version for organizer event edits.
        // Incremented only by a genuine updateEvent change; an
        // identical retry leaves it untouched.
        eventVersion: {
            type: Number,
            default: 0
        },

        // Three distinct judges assigned to a competition.
        assignedJudges: {
            type: [{
                type: mongoose.Schema.Types.ObjectId,
                ref: "User"
            }],
            default: []
        },

        // Used to coordinate simultaneous registration changes.
        registrationVersion: {
            type: Number,
            default: 0
        },

        // Tracks the actual submission order within this event.
        submissionSequence: {
            type: Number,
            default: 0
        }
    },
    {
        timestamps: true
    }
);

const Event = mongoose.model("Event", eventSchema);

export default Event;
