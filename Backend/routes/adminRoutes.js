
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import createUser from "../controllers/adminControllers/createUserController.js";
import getUsers from "../controllers/adminControllers/getUsersController.js";
import searchUsers from "../controllers/adminControllers/searchUsersController.js";
import filterUsers from "../controllers/adminControllers/filterUsersController.js";
import getAdminDashboard from "../controllers/adminControllers/adminDashboardController.js";
import getAllEvents from "../controllers/adminControllers/getAllEventsController.js";

const router = express.Router();

// Router-level protection
router.use(authMiddleware);
router.use(roleMiddleware("Admin"));

// Dashboard statistics
router.get("/dashboard", getAdminDashboard);

// Event management
router.get("/events", getAllEvents);

// User management
router.post("/users", createUser);
router.get("/users", getUsers);
router.get("/users/search", searchUsers);
router.get("/users/filter", filterUsers);

export default router;
