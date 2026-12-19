
import express from "express";

import {
    registerParticipant,
    loginUser
} from "../controllers/authControllers/authController.js";

import rateLimit from "../middleware/rateLimitMiddleware.js";

const router = express.Router();

// Credential endpoints get a brake against guessing. The limit is
// generous enough for a shared campus/assessment network.
const authRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyPrefix: "auth",
    message: "Too many sign-in attempts. Please wait and try again."
});

router.post("/register", authRateLimit, registerParticipant);
router.post("/login", authRateLimit, loginUser);

export default router;
