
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
