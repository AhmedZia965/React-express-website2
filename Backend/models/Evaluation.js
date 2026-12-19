
import mongoose from "mongoose";

const scoreSchema = new mongoose.Schema(
    {
        design: {
            type: Number,
            min: 0,
            max: 100,
            validate: Number.isInteger,
            required: true
        },
        execution: {
            type: Number,
            min: 0,
            max: 100,
            validate: Number.isInteger,
            required: true
        },
        impact: {
            type: Number,
            min: 0,
            max: 100,
            validate: Number.isInteger,
            required: true
        }
    },
    { _id: false }
);

// A private draft may be genuinely partial: any subset of the three
// criteria, with null meaning "cleared / not scored yet".
const draftScoreSchema = new mongoose.Schema(
    {
        design: {
            type: Number,
            min: 0,
            max: 100,
            validate: {
                validator: (value) =>
                    value === null || Number.isInteger(value),
                message: "Draft scores must be whole numbers."
            },
            default: null
        },
        execution: {
            type: Number,
            min: 0,
            max: 100,
            validate: {
                validator: (value) =>
                    value === null || Number.isInteger(value),
                message: "Draft scores must be whole numbers."
            },
            default: null
        },
        impact: {
            type: Number,
            min: 0,
            max: 100,
            validate: {
                validator: (value) =>
                    value === null || Number.isInteger(value),
                message: "Draft scores must be whole numbers."
            },
            default: null
        }
    },
    { _id: false }
);

const submissionVersionSchema = new mongoose.Schema(
    {
        scores: {
            type: scoreSchema,
            required: true
        },
        submittedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        submittedAt: {
            type: Date,
            required: true
        },
        version: {
            type: Number,
            required: true,
            min: 1
        }
    },
    { _id: false }
);

const evaluationSchema = new mongoose.Schema(
    {
        event: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            required: true
        },
        registration: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true
        },
        judge: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // Private working draft. It never replaces a submitted version.
        draftScores: {
            type: draftScoreSchema,
            default: null
        },
        draftUpdatedAt: {
            type: Date,
            default: null
        },

        // Latest submitted scores used for ranking.
        submittedScores: {
            type: scoreSchema,
            default: null
        },
        submittedAt: {
            type: Date,
            default: null
        },

        // Every successful submission is retained.
        submissionHistory: {
            type: [submissionVersionSchema],
            default: []
        },

        // Monotonic write version for stale-write detection. Submitted
        // version numbers live on submissionHistory entries.
        evaluationVersion: {
            type: Number,
            default: 0,
            min: 0
        },

        // Prevent further submissions after result publication.
        isLocked: {
            type: Boolean,
            default: false
        },
        lockedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

evaluationSchema.index(
    {
        event: 1,
        registration: 1,
        judge: 1
    },
    {
        unique: true
    }
);

evaluationSchema.index({
    event: 1,
    judge: 1
});

evaluationSchema.index({
    event: 1,
    registration: 1
});

const Evaluation = mongoose.model(
    "Evaluation",
    evaluationSchema
);

export default Evaluation;
