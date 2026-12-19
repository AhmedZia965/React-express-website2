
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
import cancelEvent from "../controllers/adminControllers/cancelEventController.js";

import createVenue from "../controllers/adminControllers/createVenueController.js";
import getVenues from "../controllers/adminControllers/getVenuesController.js";
import updateVenue from "../controllers/adminControllers/updateVenueController.js";
import deleteVenue from "../controllers/adminControllers/deleteVenueController.js";

import getPendingPayments from "../controllers/adminControllers/getPendingPaymentsController.js";
import getPayments from "../controllers/adminControllers/getPaymentsController.js";
import verifyPayment from "../controllers/adminControllers/verifyPaymentController.js";
import rejectPayment from "../controllers/adminControllers/rejectPaymentController.js";
import recordRefund from "../controllers/adminControllers/recordRefundController.js";
import getRefunds from "../controllers/adminControllers/getRefundsController.js";

import {
    getFestivalClock,
    advanceFestivalClock
} from "../controllers/adminControllers/festivalClockController.js";

import getAppeals from "../controllers/adminControllers/getAppealsController.js";
import getAppeal from "../controllers/adminControllers/getAppealController.js";
import ruleAppeal from "../controllers/adminControllers/ruleAppealController.js";

import getFinancialReport from "../controllers/adminControllers/getFinancialReportController.js";
import getHistoryReport from "../controllers/adminControllers/getHistoryReportController.js";
import getAuditLogs from "../controllers/adminControllers/getAuditLogsController.js";

const router = express.Router();

// Router-level protection
router.use(authMiddleware);
router.use(roleMiddleware("Admin"));

// Dashboard statistics
router.get("/dashboard", getAdminDashboard);

// Event management
router.get("/events", getAllEvents);
router.delete("/events/:id", deleteEvent);
router.post("/events/:id/cancel", cancelEvent);

// Venue management
router.post("/venues", createVenue);
router.get("/venues", getVenues);
router.put("/venues/:id", updateVenue);
router.delete("/venues/:id", deleteVenue);

// User management
router.post("/users", createUser);
router.get("/users", getUsers);
router.get("/users/search", searchUsers);
router.get("/users/filter", filterUsers);

// Payment management
router.get("/payments", getPayments);
router.get("/payments/pending", getPendingPayments);
router.put("/payments/:paymentId/verify", verifyPayment);
router.put("/payments/:paymentId/reject", rejectPayment);
router.get("/refunds", getRefunds);
router.post("/invoices/:invoiceId/refunds", recordRefund);

// Festival Clock
router.get("/festival-clock", getFestivalClock);
router.put("/festival-clock", advanceFestivalClock);

// Appeals
router.get("/appeals", getAppeals);
router.get("/appeals/:appealId", getAppeal);
router.put("/appeals/:appealId/rule", ruleAppeal);

// Reports and audit trail (Section 11)
router.get("/reports/financial", getFinancialReport);
router.get("/reports/history", getHistoryReport);
router.get("/reports/history/entry/:entryId", getHistoryReport);
router.get("/reports/history/reference/:reference", getHistoryReport);
router.get("/audit", getAuditLogs);

export default router;
