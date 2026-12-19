import express from "express";
import cors from "cors";

import authRoutes from "./routes/authRoutes.js";
import eventRoutes from "./routes/eventRoutes.js";
import festivalRoutes from "./routes/festivalRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import publicEventRoutes from "./routes/publicEventRoutes.js";
import participantRoutes from "./routes/participantRoutes.js";
import publicFestivalRoutes from "./routes/publicFestivalRoutes.js";
import judgeRoutes from "./routes/judgeRoutes.js";

const DEFAULT_ORIGINS = [
    "https://websitesecond.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173"
];

// Extra origins can be supplied without code changes, e.g.
// CORS_ORIGINS=https://example.com,https://preview.example.com
export const allowedOrigins = () => [
    ...DEFAULT_ORIGINS,
    ...(process.env.CORS_ORIGINS || "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
];

export const createApp = () => {
    const app = express();
    const origins = allowedOrigins();

    app.use(cors({
        origin: (origin, callback) => {
            if (
                !origin ||
                origins.includes(origin) ||
                /^https:\/\/websitesecond-[a-z0-9]+-nuk-3batman\.vercel\.app$/.test(origin)
            ) {
                callback(null, true);
            } else {
                callback(new Error("Not allowed by CORS"));
            }
        }
    }));

    app.use(express.json());

    app.use("/api/auth", authRoutes);
    app.use("/api/organizer/events", eventRoutes);
    app.use("/api/festival", festivalRoutes);
    app.use("/api/admin", adminRoutes);
    app.use("/api/events", publicEventRoutes);
    app.use("/api/participant", participantRoutes);
    app.use("/api/public/festival", publicFestivalRoutes);
    app.use("/api/judge", judgeRoutes);

    app.get("/", (req, res) => {
        res.status(200).json({
            success: true,
            message: "University Technology Festival API is running."
        });
    });

    return app;
};

export default createApp;
