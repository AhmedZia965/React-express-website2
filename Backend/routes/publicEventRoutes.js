
import express from "express";

import getPublicEvents from "../controllers/publicControllers/getPublicEventsController.js";
import getPublicEventDetails from "../controllers/publicControllers/getPublicEventDetailsController.js";
import getPublicVenues from "../controllers/publicControllers/getPublicVenuesController.js";
import getPublicCancellation from "../controllers/publicControllers/getPublicCancellationController.js";
import getHome from "../controllers/publicControllers/getHomeController.js";
import getPublicCompetitionResults from "../controllers/publicControllers/getPublicCompetitionResultsController.js";
import getPublicEventResults from "../controllers/publicControllers/getPublicEventResultsController.js";
import optionalAuthMiddleware from "../middleware/optionalAuthMiddleware.js";

const router = express.Router();

// Get Home page data
router.get("/home", getHome);

// Public venue list (programme browsing/filtering)
router.get("/venues", getPublicVenues);

// Get published events / three-day programme
// Query: ?day=1|2|3 &venue=<venueId|venueCode> &format= &state= &q=
router.get("/", optionalAuthMiddleware, getPublicEvents);

// Published competition results (registered before /:id)
router.get("/results/competitions", getPublicCompetitionResults);
router.get("/:id/results", getPublicEventResults);

// Preserved public cancellation record
router.get("/:id/cancellation", getPublicCancellation);

// Get one published event by ID
router.get("/:id", optionalAuthMiddleware, getPublicEventDetails);

export default router;
