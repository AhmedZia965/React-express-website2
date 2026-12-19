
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

import scheduleEvent from "../controllers/organizerControllers/scheduleEventController.js";
import getEventSchedule from "../controllers/organizerControllers/getEventScheduleController.js";
import getSchedulingOptions from "../controllers/organizerControllers/getSchedulingOptionsController.js";

import openEventAttendance from "../controllers/organizerControllers/openEventAttendanceController.js";
import getEventAttendance from "../controllers/organizerControllers/getEventAttendanceController.js";
import updateEventAttendance from "../controllers/organizerControllers/updateEventAttendanceController.js";
import finalizeEventAttendance from "../controllers/organizerControllers/finalizeEventAttendanceController.js";
import getEvaluationProgress from "../controllers/organizerControllers/getEvaluationProgressController.js";
import publishCompetitionResults from "../controllers/organizerControllers/publishCompetitionResultsController.js";
import getOrganizerCompetitionResults from "../controllers/organizerControllers/getOrganizerCompetitionResultsController.js";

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

// Event scheduling
router.get("/scheduling-options", getSchedulingOptions);
router.put("/:id/schedule", scheduleEvent);
router.get("/:id/schedule", getEventSchedule);

// Event attendance
router.post("/:id/attendance/open", openEventAttendance);
router.get("/:id/attendance", getEventAttendance);
router.put("/:id/attendance", updateEventAttendance);
router.put("/:id/attendance/finalize", finalizeEventAttendance);

// Evaluation readiness (submitted counts only, never scores)
router.get("/:id/evaluation-progress", getEvaluationProgress);

// Competition results publication and versions
router.post("/:id/results/publish", publishCompetitionResults);
router.get("/:id/results", getOrganizerCompetitionResults);

// Event entry management
router.get("/:id/entries", getEventEntries);
router.get("/:id/waiting-list", getEventWaitingList);
router.put("/:id/entries/:registrationId/withdraw", withdrawEntryOrganizer);

export default router;
