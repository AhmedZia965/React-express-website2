
import express from "express";

import getPublicEvents from "../controllers/publicControllers/getPublicEventsController.js";
import getPublicEventDetails from "../controllers/publicControllers/getPublicEventDetailsController.js";
import getHome from "../controllers/publicControllers/getHomeController.js";
import optionalAuthMiddleware from "../middleware/optionalAuthMiddleware.js";

const router = express.Router();

// Get Home page data
router.get("/home", getHome);

// Get all published events
router.get("/", optionalAuthMiddleware, getPublicEvents);

// Get one published event by ID
router.get("/:id", optionalAuthMiddleware, getPublicEventDetails);

export default router;
