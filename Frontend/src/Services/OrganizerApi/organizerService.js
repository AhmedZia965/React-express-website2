
import axios from "axios";

const BASE_URL = "https://react-express-website2.onrender.com/api";

// Get Authentication Token
const getToken = () => {
    return localStorage.getItem("token");
};

// Create Event
export const createEvent = async (eventData) => {
    const response = await axios.post(
        `${BASE_URL}/organizer/events`,
        eventData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Organizer Events
export const getOrganizerEvents = async () => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Update Event
export const updateEvent = async (eventId, eventData) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}`,
        eventData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Publish Event
export const publishEvent = async (eventId) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/publish`,
        {},
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Unpublish Event
export const unpublishEvent = async (eventId) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/unpublish`,
        {},
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Event Entries
export const getEventEntries = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/${eventId}/entries`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Event Waiting List
export const getEventWaitingList = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/${eventId}/waiting-list`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Withdraw Entry as Organizer
export const withdrawEntryOrganizer = async (
    eventId,
    registrationId,
    reason
) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/entries/${registrationId}/withdraw`,
        { reason },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Public Home / Festival Information
export const getHomeData = async () => {
    const response = await axios.get(`${BASE_URL}/events/home`);
    return response.data;
};
