import mongoose from "mongoose";

// One ruling on an appeal. The current ruling is stored on the appeal
// itself and every ruling is also retained in `rulingHistory`, so an
// earlier ruling is never lost when results move on to a new version.
const rulingSchema = new mongoose.Schema(
    {
        decision: {
            type: String,
            enum: ["Accepted", "Rejected"],
            required: true
        },
        reasons: {
            type: String,
            required: true,
            trim: true
        },
        // Whole-number replacement criterion average certified by an
        // accepted appeal; null for a rejection.
        certifiedScore: {
            type: Number,
            min: 0,
            max: 100,
            validate: {
                validator: (value) =>
                    value === null || Number.isInteger(value),
                message: "Certified scores must be whole numbers."
            },
            default: null
        },
        ruledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        ruledAt: {
            type: Date,
            required: true
        },
        // The published results version the administrator reviewed.
        reviewedResultVersion: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isInteger
        },
        // The new results version an accepted appeal published; null
        // for a rejection, which publishes nothing.
        publishedResultVersion: {
            type: Number,
            min: 1,
            validate: {
                validator: (value) =>
                    value === null || Number.isInteger(value),
                message: "Published result versions must be whole numbers."
            },
            default: null
        }
    },
    { _id: false }
);

// A recorded captain's single appeal against one criterion average of
// their team's published result. Exactly one appeal may exist per
// event + registration, whatever criterion it challenges.
const appealSchema = new mongoose.Schema(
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
        // The recorded captain who submitted the appeal.
        appellant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        // Submitted roster snapshot from the challenged ranking row.
        members: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User"
                }
            ],
            default: []
        },
        criterion: {
            type: String,
            enum: ["design", "execution", "impact"],
            required: true
        },
        grounds: {
            type: String,
            required: true,
            trim: true,
            minlength: 10,
            maxlength: 1000
        },
        // The current published version when the appeal was submitted.
        challengedResultVersion: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isInteger
        },
        // When results were first published; later versions never
        // restart the appeal window, which ends 24 hours after this.
        firstPublishedAt: {
            type: Date,
            required: true
        },
        appealWindowEndsAt: {
            type: Date,
            required: true
        },
        // Festival time at submission.
        submittedAt: {
            type: Date,
            required: true
        },
        status: {
            type: String,
            enum: ["Pending", "Accepted", "Rejected"],
            default: "Pending",
            required: true
        },
        ruling: {
            type: rulingSchema,
            default: null
        },
        rulingHistory: {
            type: [rulingSchema],
            default: []
        }
    },
    {
        timestamps: true
    }
);

appealSchema.index({ event: 1, registration: 1 }, { unique: true });
appealSchema.index({ appellant: 1, submittedAt: -1 });
appealSchema.index({ members: 1, submittedAt: -1 });
appealSchema.index({ status: 1, submittedAt: -1 });

const Appeal = mongoose.model("Appeal", appealSchema);

export default Appeal;
