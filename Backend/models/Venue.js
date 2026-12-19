
import mongoose from "mongoose";

const venueSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: true,
            unique: true,
            uppercase: true,
            trim: true,
            match: /^[A-Z0-9]+$/
        },

        name: {
            type: String,
            required: true,
            trim: true
        },

        capacity: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: Number.isInteger,
                message: "Venue capacity must be a whole number."
            }
        }
    },
    {
        timestamps: true
    }
);

const Venue = mongoose.model("Venue", venueSchema);

export default Venue;
