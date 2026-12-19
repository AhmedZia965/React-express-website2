
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import mongoose from "mongoose";
import cors from "cors";

// Import Routes
import authRoutes from "./routes/authRoutes.js";
import eventRoutes from "./routes/eventRoutes.js";
import festivalRoutes from "./routes/festivalRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import publicEventRoutes from "./routes/publicEventRoutes.js";
import participantRoutes from "./routes/participantRoutes.js";
import publicFestivalRoutes from "./routes/publicFestivalRoutes.js";

const app = express();

// Allowed Frontend Origins
const allowedOrigins = [
    "https://websitesecond.vercel.app"
];

// Middleware
app.use(cors({
    origin: (origin, callback) => {
        if (
            !origin ||
            allowedOrigins.includes(origin) ||
            /^https:\/\/websitesecond-[a-z0-9]+-nuk-3batman\.vercel\.app$/.test(origin)
        ) {
            callback(null, true);
        } else {
            callback(new Error("Not allowed by CORS"));
        }
    }
}));

app.use(express.json());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/organizer/events", eventRoutes);
app.use("/api/festival", festivalRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/events", publicEventRoutes);
app.use("/api/participant", participantRoutes);
app.use("/api/public/festival", publicFestivalRoutes);

// Test Route
app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "University Technology Festival API is running."
    });
});

// Server Configuration
const PORT = process.env.PORT || 3000;

// Connect MongoDB before starting server
mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
        console.log("Connected to MongoDB");

        app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
        });
    })
    .catch((error) => {
        console.error("Error connecting to MongoDB:", error);
    });

export default app;
