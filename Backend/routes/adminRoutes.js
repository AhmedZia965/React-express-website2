
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import createUser from "../controllers/adminControllers/createUserController.js";
import getUsers from "../controllers/adminControllers/getUsersController.js";
import searchUsers from "../controllers/adminControllers/searchUsersController.js";
import filterUsers from "../controllers/adminControllers/filterUsersController.js";
import getAdminDashboard from "../controllers/adminControllers/adminDashboardController.js";
import getAllEvents from "../controllers/adminControllers/getAllEventsController.js";
import deleteEvent from "../controllers/adminControllers/deleteEventController.js";

import {
    getFestivalClock,
    advanceFestivalClock
} from "../controllers/adminControllers/festivalClockController.js";

const router = express.Router();

// Router-level protection
router.use(authMiddleware);
router.use(roleMiddleware("Admin"));

// Dashboard statistics
router.get("/dashboard", getAdminDashboard);

// Event management
router.get("/events", getAllEvents);
router.delete("/events/:id", deleteEvent);

// User management
router.post("/users", createUser);
router.get("/users", getUsers);
router.get("/users/search", searchUsers);
router.get("/users/filter", filterUsers);

// Festival Clock
router.get("/festival-clock", getFestivalClock);
router.put("/festival-clock", advanceFestivalClock);

export default router;
