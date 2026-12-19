import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../apiConfig.js";

// Get Authentication Token
const getToken = () => {
    return localStorage.getItem("token");
};

// Get Admin Dashboard Statistics
export const getAdminDashboard = async () => {
    const response = await axios.get(
        `${BASE_URL}/admin/dashboard`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get All Festival Events
export const getAdminEvents = async () => {
    const response = await axios.get(
        `${BASE_URL}/admin/events`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Delete Festival Event
export const deleteAdminEvent = async (eventId) => {
    const response = await axios.delete(
        `${BASE_URL}/admin/events/${eventId}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get All Venues
export const getAdminVenues = async () => {
    const response = await axios.get(
        `${BASE_URL}/admin/venues`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Create Venue
export const createAdminVenue = async (venueData) => {
    const response = await axios.post(
        `${BASE_URL}/admin/venues`,
        venueData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Update Venue
export const updateAdminVenue = async (venueId, venueData) => {
    const response = await axios.put(
        `${BASE_URL}/admin/venues/${venueId}`,
        venueData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Delete Venue
export const deleteAdminVenue = async (venueId) => {
    const response = await axios.delete(
        `${BASE_URL}/admin/venues/${venueId}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get All Users
export const getUsers = async () => {
    const response = await axios.get(
        `${BASE_URL}/admin/users`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Search Users
export const searchUsers = async (search) => {
    const response = await axios.get(
        `${BASE_URL}/admin/users/search`,
        {
            params: { search },
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Filter Users by Role
export const filterUsers = async (role) => {
    const response = await axios.get(
        `${BASE_URL}/admin/users/filter`,
        {
            params: { role },
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Create Organizer or Judge
export const createUser = async (userData) => {
    const response = await axios.post(
        `${BASE_URL}/admin/users`,
        userData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Festival Configuration
export const getFestivalConfig = async () => {
    const response = await axios.get(
        `${BASE_URL}/festival/config`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Update Festival Configuration
export const updateFestivalConfig = async (configData) => {
    const response = await axios.put(
        `${BASE_URL}/festival/config`,
        configData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Festival Clock
export const getFestivalClock = async () => {
    const response = await axios.get(
        `${BASE_URL}/festival/clock`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Advance Festival Clock
export const advanceFestivalClock = async (clockData) => {
    const response = await axios.put(
        `${BASE_URL}/festival/clock/advance`,
        clockData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Pending Payments
export const getPendingPayments = async () => {
    const response = await axios.get(
        `${BASE_URL}/admin/payments/pending`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Payments (history, optionally filtered by status/search/entry/event)
export const getPayments = async (filters = {}) => {
    const params = new URLSearchParams();

    ['status', 'q', 'entryId', 'reference', 'eventId'].forEach((key) => {
        const value = filters?.[key];

        if (value !== undefined && value !== null && String(value).trim() !== '') {
            params.set(key, String(value).trim());
        }
    });

    const queryString = params.toString();
    const response = await axios.get(
        `${BASE_URL}/admin/payments${queryString ? `?${queryString}` : ''}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Verify Payment
export const verifyPayment = async (paymentId) => {
    const response = await axios.put(
        `${BASE_URL}/admin/payments/${paymentId}/verify`,
        {},
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Reject Payment
export const rejectPayment = async (paymentId, reason) => {
    const response = await axios.put(
        `${BASE_URL}/admin/payments/${paymentId}/reject`,
        { reason },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
// Cancel Published Event (preserves cancellation/financial history)
export const cancelAdminEvent = async (eventId, reason) => {
    const response = await axios.post(
        `${BASE_URL}/admin/events/${eventId}/cancel`,
        { reason },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Refund Workspace (entitlements, installments, history)
export const getRefunds = async (filters = {}) => {
    const params = new URLSearchParams();

    ['q', 'eventId', 'invoiceId', 'entryId', 'onlyDue'].forEach((key) => {
        const value = filters?.[key];

        if (value !== undefined && value !== null && String(value).trim() !== '') {
            params.set(key, String(value).trim());
        }
    });

    const queryString = params.toString();
    const response = await axios.get(
        `${BASE_URL}/admin/refunds${queryString ? `?${queryString}` : ''}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Record Refund Installment
export const recordRefund = async (invoiceId, refundData) => {
    const response = await axios.post(
        `${BASE_URL}/admin/invoices/${invoiceId}/refunds`,
        refundData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Appeals Queue (optionally filtered by event, status or search text)
export const getAdminAppeals = async (filters = {}) => {
    const params = new URLSearchParams();

    ['event', 'status', 'q'].forEach((key) => {
        const value = filters?.[key];

        if (value !== undefined && value !== null && String(value).trim() !== '') {
            params.set(key, String(value).trim());
        }
    });

    const queryString = params.toString();
    const response = await axios.get(
        `${BASE_URL}/admin/appeals${queryString ? `?${queryString}` : ''}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get One Appeal With The Current Published Result And Appeal Window
export const getAdminAppeal = async (appealId) => {
    const response = await axios.get(
        `${BASE_URL}/admin/appeals/${appealId}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Rule On An Appeal
// rulingData: { decision: 'Accepted' | 'Rejected', reasons,
//               certifiedScore (accepted only), expectedResultVersion }
export const ruleAdminAppeal = async (appealId, rulingData) => {
    const response = await axios.put(
        `${BASE_URL}/admin/appeals/${appealId}/rule`,
        rulingData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Financial Report (optionally filtered by organizer and/or event,
// with paginated entries)
export const getFinancialReport = async (filters = {}) => {
    const params = new URLSearchParams();

    ['organizerId', 'eventId', 'page', 'limit'].forEach((key) => {
        const value = filters?.[key];

        if (value !== undefined && value !== null && String(value).trim() !== '') {
            params.set(key, String(value).trim());
        }
    });

    const queryString = params.toString();
    const response = await axios.get(
        `${BASE_URL}/admin/reports/financial${queryString ? `?${queryString}` : ''}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get One Entry's Financial History / Statement, looked up by exactly
// one of entryId or payment reference
export const getFinancialHistory = async (filters = {}) => {
    const params = new URLSearchParams();

    ['entryId', 'reference'].forEach((key) => {
        const value = filters?.[key];

        if (value !== undefined && value !== null && String(value).trim() !== '') {
            params.set(key, String(value).trim());
        }
    });

    const queryString = params.toString();
    const response = await axios.get(
        `${BASE_URL}/admin/reports/history${queryString ? `?${queryString}` : ''}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Audit Logs (optionally filtered by event, action, entity type,
// actor type and festival-time range, paginated)
export const getAuditLogs = async (filters = {}) => {
    const params = new URLSearchParams();

    ['eventId', 'action', 'entityType', 'actorType', 'from', 'to', 'page', 'limit']
        .forEach((key) => {
            const value = filters?.[key];

            if (value !== undefined && value !== null && String(value).trim() !== '') {
                params.set(key, String(value).trim());
            }
        });

    const queryString = params.toString();
    const response = await axios.get(
        `${BASE_URL}/admin/audit${queryString ? `?${queryString}` : ''}`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
