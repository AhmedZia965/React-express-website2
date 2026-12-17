
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import getProfile from "../controllers/participantControllers/getProfileController.js";
import updateProfile from "../controllers/participantControllers/updateProfileController.js";

const router = express.Router();

// Protect all participant routes
router.use(authMiddleware);
router.use(roleMiddleware("Participant"));

// Participant Profile Routes
router.get("/profile", getProfile);
router.put("/profile", updateProfile);

export default router;
