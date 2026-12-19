
import axios from "axios";

const BASE_URL = "https://react-express-website2.onrender.com/api";

// Get Authentication Token
const getToken = () => {
    return localStorage.getItem("token");
};

// Common Authentication Headers
const getAuthConfig = () => ({
    headers: {
        Authorization: `Bearer ${getToken()}`
    }
});

// Register Participant
export const registerParticipant = async (userData) => {
    const response = await axios.post(
        `${BASE_URL}/auth/register`,
        userData
    );

    return response.data;
};

// Login User
export const loginUser = async (credentials) => {
    const response = await axios.post(
        `${BASE_URL}/auth/login`,
        credentials
    );

    return response.data;
};

// Get Participant Profile
export const getParticipantProfile = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/profile`,
        getAuthConfig()
    );

    return response.data;
};

// Update Participant Profile
export const updateParticipantProfile = async (profileData) => {
    const response = await axios.put(
        `${BASE_URL}/participant/profile`,
        profileData,
        getAuthConfig()
    );

    return response.data;
};

// Register for Workshop
export const registerForEvent = async (registrationData) => {
    const response = await axios.post(
        `${BASE_URL}/participant/registrations`,
        registrationData,
        getAuthConfig()
    );

    return response.data;
};

// Get My Registered Events
export const getMyRegistrations = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/registrations`,
        getAuthConfig()
    );

    return response.data;
};

// Create Competition Team
export const createTeam = async (teamData) => {
    const response = await axios.post(
        `${BASE_URL}/participant/teams`,
        teamData,
        getAuthConfig()
    );

    return response.data;
};

// Get My Teams
export const getMyTeams = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/teams`,
        getAuthConfig()
    );

    return response.data;
};

// Invite Team Member
export const inviteTeamMember = async (teamId, invitationData) => {
    const response = await axios.post(
        `${BASE_URL}/participant/teams/${teamId}/invitations`,
        invitationData,
        getAuthConfig()
    );

    return response.data;
};

// Submit Team Entry
export const submitTeamEntry = async (teamId) => {
    const response = await axios.post(
        `${BASE_URL}/participant/teams/${teamId}/submit`,
        {},
        getAuthConfig()
    );

    return response.data;
};

// Leave Team
export const leaveTeam = async (teamId) => {
    const response = await axios.post(
        `${BASE_URL}/participant/teams/${teamId}/leave`,
        {},
        getAuthConfig()
    );

    return response.data;
};

// Transfer Team Captaincy
export const transferCaptain = async (teamId, captainData) => {
    const response = await axios.put(
        `${BASE_URL}/participant/teams/${teamId}/transfer-captain`,
        captainData,
        getAuthConfig()
    );

    return response.data;
};

// Get My Invitations
export const getMyInvitations = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/invitations`,
        getAuthConfig()
    );

    return response.data;
};

// Respond to Team Invitation
export const respondToInvitation = async (invitationId, responseData) => {
    const response = await axios.put(
        `${BASE_URL}/participant/invitations/${invitationId}/respond`,
        responseData,
        getAuthConfig()
    );

    return response.data;
};

// Revoke Team Invitation
export const revokeInvitation = async (invitationId) => {
    const response = await axios.put(
        `${BASE_URL}/participant/invitations/${invitationId}/revoke`,
        {},
        getAuthConfig()
    );

    return response.data;
};

// Withdraw Registration
export const withdrawEntry = async (registrationId) => {
    const response = await axios.put(
        `${BASE_URL}/participant/registrations/${registrationId}/withdraw`,
        {},
        getAuthConfig()
    );

    return response.data;
};

// Get My Notifications
export const getMyNotifications = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/notifications`,
        getAuthConfig()
    );

    return response.data;
};

// Mark Notification as Read
export const markNotificationRead = async (notificationId) => {
    const response = await axios.put(
        `${BASE_URL}/participant/notifications/${notificationId}/read`,
        {},
        getAuthConfig()
    );

    return response.data;
};

// Get Public Festival Information
export const getPublicFestival = async () => {
    const response = await axios.get(
        `${BASE_URL}/public/festival`,
        getAuthConfig()
    );

    return response.data;
};

// Get My Invoices
export const getMyInvoices = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/invoices`,
        getAuthConfig()
    );

    return response.data;
};

// Get Invoice Details and Payment History
export const getInvoiceDetails = async (invoiceId) => {
    const response = await axios.get(
        `${BASE_URL}/participant/invoices/${invoiceId}`,
        getAuthConfig()
    );

    return response.data;
};

// Submit Invoice Payment
export const submitInvoicePayment = async (invoiceId, paymentData) => {
    const response = await axios.post(
        `${BASE_URL}/participant/invoices/${invoiceId}/payments`,
        paymentData,
        getAuthConfig()
    );

    return response.data;
};