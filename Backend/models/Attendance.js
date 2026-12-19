
import mongoose from "mongoose";

const attendanceMemberSchema = new mongoose.Schema(
    {
        participant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        name: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            trim: true
        },

        status: {
            type: String,
            enum: ["Pending", "Present", "Absent"],
            default: "Pending",
            required: true
        },

        markedAt: {
            type: Date,
            default: null
        },

        markedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        }
    },
    { _id: false }
);

const attendanceEntrySchema = new mongoose.Schema(
    {
        registration: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "EventRegistration",
            required: true
        },

        invoice: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Invoice",
            required: true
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

        // Captain recorded when the original team roster was submitted.
        originalCaptain: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        // Original submitted roster size, with the captain counted once.
        submittedRosterSize: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: Number.isInteger,
                message: "Submitted roster size must be a whole number."
            }
        },

        members: {
            type: [attendanceMemberSchema],
            required: true,
            validate: {
                validator: members => members.length > 0,
                message: "Every attendance entry must contain at least one participant."
            }
        },

        // Eligibility is evaluated when attendance is finalized.
        eligibilityStatus: {
            type: String,
            enum: ["Pending", "Eligible", "Excluded"],
            default: "Pending",
            required: true
        },

        // Preserves why an entry was excluded from competition.
        exclusionReason: {
            type: String,
            trim: true,
            default: null
        },

        // Qualification counts recorded at finalization (Section 6/9).
        presentCount: { type: Number, default: null },
        requiredPresentCount: { type: Number, default: null },
        captainPresent: { type: Boolean, default: null }
    },
    { _id: false }
);

const attendanceSchema = new mongoose.Schema(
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

        eventFormat: {
            type: String,
            enum: ["Workshop", "Competition", null],
            default: null
        },

        attendanceVersion: {
            type: Number,
            default: 0
        },

        openedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        openedAt: {
            type: Date,
            required: true
        },

        scheduleSnapshot: {
            festivalDay: {
                type: Number,
                required: true
            },

            venue: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Venue",
                required: true
            },

            venueCode: {
                type: String,
                required: true
            },

            venueName: {
                type: String,
                required: true
            },

            sessionStart: {
                type: Date,
                required: true
            },

            sessionEnd: {
                type: Date,
                required: true
            },

            scheduleVersion: {
                type: Number,
                required: true
            },

            assignedJudges: {
                type: [{
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User"
                }],
                default: []
            }
        },

        entries: {
            type: [attendanceEntrySchema],
            default: []
        },

        isFinalized: {
            type: Boolean,
            default: false
        },

        finalizedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        finalizedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

// Participant lookup index
attendanceSchema.index({
    "entries.members.participant": 1
});

const Attendance = mongoose.model(
    "Attendance",
    attendanceSchema
);

export default Attendance;
