import express from "express";

import getPublicFestival from "../controllers/publicControllers/getPublicFestivalController.js";

const router = express.Router();

// Festival information is public: visitors browse without logging in.
router.get("/", getPublicFestival);

export default router;
