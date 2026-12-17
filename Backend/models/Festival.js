
import mongoose from "mongoose";

const festivalSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            default: "University Technology Festival"
        },

        startDate: {
            type: Date,
            required: true
        },

        endDate: {
            type: Date,
            required: true
        },

        festivalClock: {
            type: Date,
            required: true
        },

        datesLocked: {
            type: Boolean,
            default: false
        },

        configuredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true
    }
);

// Only one festival configuration is allowed
festivalSchema.index({}, { unique: true });

const Festival = mongoose.model("Festival", festivalSchema);

export default Festival;
