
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

// Get Scheduling Options (Venues and Judges)
export const getSchedulingOptions = async () => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/scheduling-options`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Current Event Schedule
export const getEventSchedule = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/${eventId}/schedule`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Schedule or Reschedule Event
export const scheduleEvent = async (eventId, scheduleData) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/schedule`,
        scheduleData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Open Event Attendance
export const openEventAttendance = async (eventId) => {
    const response = await axios.post(
        `${BASE_URL}/organizer/events/${eventId}/attendance/open`,
        {},
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Event Attendance
export const getEventAttendance = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/${eventId}/attendance`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Update Event Attendance
export const updateEventAttendance = async (eventId, updates) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/attendance`,
        { updates },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Finalize Event Attendance
export const finalizeEventAttendance = async (eventId) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/attendance/finalize`,
        {},
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
