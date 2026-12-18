
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import createEvent from "../controllers/organizerControllers/createEventController.js";
import getOrganizerEvents from "../controllers/organizerControllers/getEventsController.js";
import updateEvent from "../controllers/organizerControllers/updateEventController.js";
import publishEvent from "../controllers/organizerControllers/publishEventController.js";
import unpublishEvent from "../controllers/organizerControllers/unpublishEventController.js";

import getEventEntries from "../controllers/organizerControllers/getEventEntriesController.js";
import getEventWaitingList from "../controllers/organizerControllers/getEventWaitingListController.js";
import withdrawEntryOrganizer from "../controllers/organizerControllers/withdrawEntryOrganizerController.js";

const router = express.Router();

// Router-level protection
router.use(authMiddleware);
router.use(roleMiddleware("Organizer"));

// Organizer event routes
router.post("/", createEvent);
router.get("/", getOrganizerEvents);
router.put("/:id", updateEvent);
router.put("/:id/publish", publishEvent);
router.put("/:id/unpublish", unpublishEvent);

// Event entry management
router.get("/:id/entries", getEventEntries);
router.get("/:id/waiting-list", getEventWaitingList);
router.put("/:id/entries/:registrationId/withdraw", withdrawEntryOrganizer);

export default router;
