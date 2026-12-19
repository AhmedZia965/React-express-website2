
import mongoose from "mongoose";
import bcrypt from "bcrypt";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true
        },

        password: {
            type: String,
            required: true,
            minlength: 8,
            select: false
        },

        // Dedicated assessment accounts are marked so they can be
        // identified, rotated or removed after assessment.
        isAssessmentAccount: {
            type: Boolean,
            default: false
        },

        role: {
            type: String,
            enum: ["Admin", "Organizer", "Participant", "Judge"],
            required: true
        },

        university: {
            type: String,
            trim: true,
            required: function () {
                return this.role === "Participant";
            }
        },

        division: {
            type: String,
            enum: ["A", "B", "C"],
            required: function () {
                return this.role === "Participant";
            }
        }
    },
    {
        timestamps: true
    }
);

// Hash password before saving
userSchema.pre("save", async function () {
    if (!this.isModified("password")) {
        return;
    }

    this.password = await bcrypt.hash(this.password, 12);
});

// Compare entered password with hashed password
userSchema.methods.comparePassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", userSchema);

export default User;
