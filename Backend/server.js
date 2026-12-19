import dotenv from "dotenv";
import { pathToFileURL } from "node:url";

import { validateEnvironment } from "./utils/environment.js";

import express from "express";
import cors from "cors";
import mongoose from "mongoose";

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

const deploymentCommit = () =>
    process.env.RENDER_GIT_COMMIT ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GIT_COMMIT ||
    process.env.COMMIT_SHA ||
    null;

const healthPayload = () => ({
    success: true,
    status: "ok",
    message: "University Technology Festival API is running.",
    // Deployment platforms expose the commit under different names.
    // Only the commit id is reported, never environment values.
    commit: deploymentCommit(),
    database:
        mongoose.connection.readyState === 1 ? "connected" : "not-connected",
    timestamp: new Date().toISOString()
});

export const createApp = () => {
    const app = express();
    const origins = allowedOrigins();

    app.disable("x-powered-by");
    // Render/Vercel terminate TLS in front of the app. One proxy hop
    // makes req.ip useful for rate limiting without trusting a chain.
    if (process.env.TRUST_PROXY === "true") {
        app.set("trust proxy", 1);
    }

    // Security headers without a new dependency. The API serves JSON
    // only, so a restrictive policy is safe here.
    app.use((req, res, next) => {
        res.set({
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Cross-Origin-Resource-Policy": "same-site",
            "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"
        });
        // Authenticated (and credential-bearing auth) responses must
        // never be stored by browsers or shared caches.
        if (
            req.headers.authorization ||
            req.path.startsWith("/api/auth")
        ) {
            res.set("Cache-Control", "no-store");
        }
        if (req.secure || req.headers["x-forwarded-proto"] === "https") {
            res.set(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains"
            );
        }
        next();
    });

    app.use(cors({
        origin: (origin, callback) => {
            if (
                !origin ||
                origins.includes(origin) ||
                /^https:\/\/websitesecond-[a-z0-9]+-nuk-3batman\.vercel\.app$/.test(origin)
            ) {
                callback(null, true);
            } else {
                const error = new Error("Not allowed by CORS");
                error.statusCode = 403;
                error.code = "CORS_NOT_ALLOWED";
                callback(error);
            }
        }
    }));

    // Every API payload in this project is a small JSON document.
    app.use(express.json({ limit: "100kb" }));

    app.get("/", (req, res) => {
        res.status(200).json(healthPayload());
    });
    app.get("/api/health", (req, res) => {
        res.status(200).json(healthPayload());
    });

    app.use("/api/auth", authRoutes);
    app.use("/api/organizer/events", eventRoutes);
    app.use("/api/festival", festivalRoutes);
    app.use("/api/admin", adminRoutes);
    app.use("/api/events", publicEventRoutes);
    app.use("/api/participant", participantRoutes);
    app.use("/api/public/festival", publicFestivalRoutes);
    app.use("/api/judge", judgeRoutes);

    app.use((req, res) => {
        res.status(404).json({
            success: false,
            code: "NOT_FOUND",
            message: "Route not found."
        });
    });

    // Sanitized error handler: JSON parse errors, CORS rejections and
    // oversized bodies get stable responses; stack traces and internal
    // messages never reach clients.
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);

        if (error?.type === "entity.too.large") {
            return res.status(413).json({
                success: false,
                code: "PAYLOAD_TOO_LARGE",
                message: "Request body is too large."
            });
        }
        if (error instanceof SyntaxError && "body" in error) {
            return res.status(400).json({
                success: false,
                code: "INVALID_JSON",
                message: "Request body must be valid JSON."
            });
        }
        if (error?.code === "CORS_NOT_ALLOWED") {
            return res.status(403).json({
                success: false,
                code: "CORS_NOT_ALLOWED",
                message: "Origin is not allowed."
            });
        }

        console.error("Unhandled API error:", error?.message || error);
        return res.status(500).json({
            success: false,
            code: "INTERNAL_ERROR",
            message: "Something went wrong. Please try again."
        });
    });

    return app;
};


// Default app instance for compatibility with existing imports.
// Creating it has no side effects: no environment loading, database
// connection or listening happens on import.
export const app = createApp();

export default app;

// Only connect and listen when this file is run directly
// (`node server.js`), never when it is imported by tests or tooling.
const isRunDirectly =
    Boolean(process.argv[1]) &&
    import.meta.url === pathToFileURL(process.argv[1]).href;

if (isRunDirectly) {
    dotenv.config();

    const problems = validateEnvironment();
    if (problems.length > 0) {
        // Names only, never values.
        console.error(
            `Server configuration error: ${problems.join("; ")}. ` +
            "Set the variables in the deployment environment and restart."
        );
        process.exit(1);
    }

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
            console.error("Error connecting to MongoDB:", error.message);
            process.exit(1);
        });
}
