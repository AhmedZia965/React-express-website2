
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import {
    getFestivalConfig,
    updateFestivalConfig
} from "../controllers/adminControllers/festivalConfigController.js";

import {
    getFestivalClock,
    advanceFestivalClock
} from "../controllers/adminControllers/festivalClockController.js";

const router = express.Router();

// Router-level protection
router.use(authMiddleware);
router.use(roleMiddleware("Admin"));

// Festival configuration
router.get("/config", getFestivalConfig);
router.put("/config", updateFestivalConfig);

// Festival clock
router.get("/clock", getFestivalClock);
router.put("/clock/advance", advanceFestivalClock);

export default router;
