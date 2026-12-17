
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

const app = express();

// Middleware
app.use(cors({
    origin: "https://websitesecond.vercel.app"
}));
app.use(express.json());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/organizer/events", eventRoutes);
app.use("/api/festival", festivalRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/events", publicEventRoutes);
app.use("/api/participant", participantRoutes);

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
