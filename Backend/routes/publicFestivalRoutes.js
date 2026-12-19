import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import getPublicFestival from "../controllers/publicControllers/getPublicFestivalController.js";

const router = express.Router();

router.use(authMiddleware);

// Festival information accessible to all authenticated roles
router.get("/", getPublicFestival);

export default router;