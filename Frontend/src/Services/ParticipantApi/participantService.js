
import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../apiConfig.js";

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

// Get My Attendance Outcomes
export const getMyAttendance = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/attendance`,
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
// Alias: the schedule view is backed by the registrations endpoint, whose
// response also carries the grouped `schedule` object when available.
export const getMySchedule = getMyRegistrations;

// Get My Published Competition Results (own teams only)
export const getMyResults = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/results`,
        getAuthConfig()
    );

    return response.data;
};

// Get My Result For One Registration, optionally at a published version
export const getMyRegistrationResult = async (registrationId, version) => {
    const response = await axios.get(
        `${BASE_URL}/participant/registrations/${registrationId}/result`,
        {
            ...getAuthConfig(),
            ...(version !== undefined && version !== null && version !== ''
                ? { params: { version } }
                : {})
        }
    );

    return response.data;
};

// Get My Appeals (appeals submitted for my teams' results)
export const getMyAppeals = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/appeals`,
        getAuthConfig()
    );

    return response.data;
};

// Get Appeal State For One Registration (existing appeal, appeal window,
// whether the recorded captain may still appeal, and the current result)
export const getRegistrationAppeal = async (registrationId) => {
    const response = await axios.get(
        `${BASE_URL}/participant/registrations/${registrationId}/appeal`,
        getAuthConfig()
    );

    return response.data;
};

// Submit An Appeal Against A Published Criterion Average
// appealData: { criterion: 'design' | 'execution' | 'impact', grounds }
export const submitAppeal = async (registrationId, appealData) => {
    const response = await axios.post(
        `${BASE_URL}/participant/registrations/${registrationId}/appeal`,
        appealData,
        getAuthConfig()
    );

    return response.data;
};

// Extract the server's own reason from an axios error or a response payload,
// tolerating the different shapes the API may use
// ({ message }, { error }, { reason }, { errors: [...] }, { details }).
export const extractServerMessage = (errorOrPayload, fallback = '') => {
    const data = errorOrPayload?.response?.data ?? errorOrPayload;

    if (typeof data === 'string' && data.trim()) {
        return data.trim();
    }

    if (data && typeof data === 'object') {
        const message =
            data.message ||
            (typeof data.error === 'string' ? data.error : '') ||
            data.reason ||
            data.details;

        if (typeof message === 'string' && message.trim()) {
            return message.trim();
        }

        if (Array.isArray(data.errors) && data.errors.length > 0) {
            const messages = data.errors
                .map((item) =>
                    typeof item === 'string'
                        ? item
                        : item?.message || item?.reason || ''
                )
                .filter(Boolean);

            if (messages.length > 0) {
                return messages.join(' ');
            }
        }
    }

    if (
        errorOrPayload instanceof Error &&
        errorOrPayload.message &&
        !errorOrPayload.response
    ) {
        return errorOrPayload.message;
    }

    return fallback;
};

// Prefix a registration failure with a plain-language category (full,
// waiting, schedule conflict, allowance, cancelled, closed, ...) while
// always keeping the server's exact reason visible after it.
export const formatRegistrationError = (
    errorOrPayload,
    fallback = 'Unable to complete registration. Please try again.'
) => {
    const serverMessage = extractServerMessage(errorOrPayload, '');
    const data = errorOrPayload?.response?.data ?? errorOrPayload;
    const code = String(
        data?.code || data?.errorCode || data?.reasonCode || ''
    ).toLowerCase();
    const haystack = `${code} ${serverMessage}`.toLowerCase();

    const categories = [
        [/cancel/, 'Event cancelled'],
        [
            /closed|closing|not (yet )?open|registration.*(ended|over)|deadline/,
            'Registration closed'
        ],
        [/conflict|overlap|clash|same time/, 'Schedule conflict'],
        [
            /allowance|limit|maximum|max(imum)? (of )?\d|too many|quota/,
            'Registration allowance reached'
        ],
        [/full|capacity|no (places|vacancies|seats)|sold out/, 'Event full'],
        [/waiting|waitlist|queue/, 'Waiting list'],
        [/already|duplicate/, 'Already registered'],
        [/division|eligib|not eligible/, 'Eligibility']
    ];

    const category = categories.find(([pattern]) => pattern.test(haystack));

    if (!serverMessage) {
        return category ? `${category[1]}. ${fallback}` : fallback;
    }

    return category
        ? `${category[1]}: ${serverMessage}`
        : serverMessage;
};
