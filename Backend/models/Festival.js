
import mongoose from "mongoose";

const festivalSchema = new mongoose.Schema(
    {
        _id: {
            type: String,
            default: "UNIVERSITY_TECH_FESTIVAL"
        },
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
        registrationVersion: {
            type: Number,
            default: 0
        },
        scheduleVersion: {
            type: Number,
            default: 0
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
    { timestamps: true }
);

const Festival = mongoose.model("Festival", festivalSchema);

export default Festival;
