import mongoose from "mongoose";

// An exact rational value with its two-decimal display string, as
// produced by Backend/utils/ranking.js.
const rationalSchema = new mongoose.Schema(
    {
        numerator: {
            type: Number,
            required: true,
            validate: Number.isInteger
        },
        denominator: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isInteger
        },
        display: {
            type: String,
            required: true,
            trim: true
        }
    },
    { _id: false }
);

const scoreSchema = new mongoose.Schema(
    {
        design: { type: Number, min: 0, max: 100, required: true },
        execution: { type: Number, min: 0, max: 100, required: true },
        impact: { type: Number, min: 0, max: 100, required: true }
    },
    { _id: false }
);

// One judge evaluation exactly as it stood when this version was
// published, so a later appeal version can be audited against it.
const evaluationSnapshotSchema = new mongoose.Schema(
    {
        judge: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        evaluation: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Evaluation",
            required: true
        },
        version: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isInteger
        },
        scores: {
            type: scoreSchema,
            required: true
        }
    },
    { _id: false }
);

// Designed for Section 10: an appeal ruling may certify a replacement
// criterion average. `certifiedScore` stays flexible (a number or a
// rational pair) until the appeals contract is fixed.
const certifiedOverrideSchema = new mongoose.Schema(
    {
        criterion: {
            type: String,
            enum: ["design", "execution", "impact"],
            required: true
        },
        certifiedScore: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        },
        appeal: {
            type: mongoose.Schema.Types.ObjectId,
            default: null
        },
        rulingReason: {
            type: String,
            trim: true,
            default: null
        },
        ruledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        ruledAt: {
            type: Date,
            default: null
        }
    },
    { _id: false }
);

const rankingRowSchema = new mongoose.Schema(
    {
        registration: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true
        },
        teamName: {
            type: String,
            trim: true,
            default: null
        },
        originalCaptain: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        // Submitted roster at publication time.
        members: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User"
                }
            ],
            default: []
        },
        rank: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isInteger
        },
        submissionSequence: {
            type: Number,
            default: null
        },
        submittedAt: {
            type: Date,
            default: null
        },
        criterionAverages: {
            design: { type: rationalSchema, required: true },
            execution: { type: rationalSchema, required: true },
            impact: { type: rationalSchema, required: true }
        },
        weightedTotal: {
            type: rationalSchema,
            required: true
        },
        evaluations: {
            type: [evaluationSnapshotSchema],
            default: []
        },
        certifiedOverrides: {
            type: [certifiedOverrideSchema],
            default: []
        }
    },
    { _id: false }
);

const excludedRowSchema = new mongoose.Schema(
    {
        registration: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true
        },
        teamName: {
            type: String,
            trim: true,
            default: null
        },
        originalCaptain: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        members: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User"
                }
            ],
            default: []
        },
        exclusionReason: {
            type: String,
            trim: true,
            default: null
        },
        presentCount: {
            type: Number,
            default: null
        },
        requiredPresentCount: {
            type: Number,
            default: null
        },
        submittedRosterSize: {
            type: Number,
            default: null
        },
        captainPresent: {
            type: Boolean,
            default: null
        }
    },
    { _id: false }
);

// One immutable document per publication version of a competition's
// results. Version 1 is the initial publication; a successful appeal
// (Section 10) creates the next version instead of editing this record,
// so every published version stays retrievable exactly as published.
const competitionResultSchema = new mongoose.Schema(
    {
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
        version: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isInteger
        },
        // When version 1 was first published; carried onto later versions.
        firstPublishedAt: {
            type: Date,
            required: true
        },
        // When this version was published (festival time).
        publishedAt: {
            type: Date,
            required: true
        },
        publishedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        source: {
            type: String,
            enum: ["Initial", "Appeal"],
            default: "Initial",
            required: true
        },
        // The appeal that produced this version (Section 10 model pending).
        appeal: {
            type: mongoose.Schema.Types.ObjectId,
            default: null
        },
        rankings: {
            type: [rankingRowSchema],
            default: []
        },
        excludedTeams: {
            type: [excludedRowSchema],
            default: []
        }
    },
    {
        timestamps: true
    }
);

competitionResultSchema.index(
    { event: 1, version: 1 },
    { unique: true }
);
competitionResultSchema.index({ publishedAt: -1 });
competitionResultSchema.index({ "rankings.members": 1 });
competitionResultSchema.index({ "excludedTeams.members": 1 });

// Published versions are immutable history.
const immutableError = () =>
    new Error(
        "Published competition results are immutable; publish a new version instead."
    );

competitionResultSchema.pre("save", function () {
    if (!this.isNew) throw immutableError();
});
for (const operation of [
    "updateOne",
    "updateMany",
    "findOneAndUpdate",
    "findOneAndReplace",
    "replaceOne",
    "deleteOne",
    "deleteMany",
    "findOneAndDelete"
]) {
    competitionResultSchema.pre(operation, function () {
        throw immutableError();
    });
}

const CompetitionResult = mongoose.model(
    "CompetitionResult",
    competitionResultSchema
);

export default CompetitionResult;
