import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";
import rateLimit from "../middleware/rateLimitMiddleware.js";

import getProfile from "../controllers/participantControllers/getProfileController.js";
import updateProfile from "../controllers/participantControllers/updateProfileController.js";
import registerForEvent from "../controllers/participantControllers/registerForEventController.js";
import getMyRegistrations from "../controllers/participantControllers/getMyRegistrationsController.js";
import getMyAttendance from "../controllers/participantControllers/getMyAttendanceController.js";
import getMyInvoices from "../controllers/participantControllers/getMyInvoicesController.js";
import getInvoiceDetails from "../controllers/participantControllers/getInvoiceDetailsController.js";
import submitPayment from "../controllers/participantControllers/submitPaymentController.js";
import createTeam from "../controllers/participantControllers/createTeamController.js";
import getMyTeams from "../controllers/participantControllers/getMyTeamsController.js";
import inviteTeamMember from "../controllers/participantControllers/inviteTeamMemberController.js";
import submitTeamEntry from "../controllers/participantControllers/submitTeamEntryController.js";
import leaveTeam from "../controllers/participantControllers/leaveTeamController.js";
import transferCaptain from "../controllers/participantControllers/transferCaptainController.js";
import getMyInvitations from "../controllers/participantControllers/getMyInvitationsController.js";
import respondToInvitation from "../controllers/participantControllers/respondToInvitationController.js";
import revokeInvitation from "../controllers/participantControllers/revokeInvitationController.js";
import withdrawEntry from "../controllers/participantControllers/withdrawEntryController.js";
import getMyNotifications from "../controllers/participantControllers/getMyNotificationsController.js";
import markNotificationRead from "../controllers/participantControllers/markNotificationReadController.js";
import getMyResults from "../controllers/participantControllers/getMyResultsController.js";
import getMyRegistrationResult from "../controllers/participantControllers/getMyRegistrationResultController.js";
import submitAppeal from "../controllers/participantControllers/submitAppealController.js";
import getMyAppeals from "../controllers/participantControllers/getMyAppealsController.js";
import getMyRegistrationAppeal from "../controllers/participantControllers/getMyRegistrationAppealController.js";

const router = express.Router();

router.use(authMiddleware);
router.use(roleMiddleware("Participant"));

router.get("/profile", getProfile);
router.put("/profile", updateProfile);

router.post("/registrations", registerForEvent);
router.get("/registrations", getMyRegistrations);
router.get("/attendance", getMyAttendance);
router.get("/registrations/:registrationId/attendance", getMyAttendance);

router.get("/invoices", getMyInvoices);
router.get("/invoices/:invoiceId", getInvoiceDetails);
router.post(
    "/invoices/:invoiceId/payments",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: "payment-submit" }),
    submitPayment
);

router.post("/teams", createTeam);
router.get("/teams", getMyTeams);

router.post("/teams/:teamId/invitations", inviteTeamMember);
router.post("/teams/:teamId/submit", submitTeamEntry);
router.post("/teams/:teamId/leave", leaveTeam);
router.put("/teams/:teamId/transfer-captain", transferCaptain);

router.get("/invitations", getMyInvitations);
router.put("/invitations/:invitationId/respond", respondToInvitation);
router.put("/invitations/:invitationId/revoke", revokeInvitation);

router.put("/registrations/:registrationId/withdraw", withdrawEntry);

router.get("/results", getMyResults);
router.get("/registrations/:registrationId/result", getMyRegistrationResult);

router.post(
    "/registrations/:registrationId/appeal",
    rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyPrefix: "appeal-submit" }),
    submitAppeal
);
router.get("/appeals", getMyAppeals);
router.get("/registrations/:registrationId/appeal", getMyRegistrationAppeal);

router.get("/notifications", getMyNotifications);
router.put("/notifications/:notificationId/read", markNotificationRead);

export default router;