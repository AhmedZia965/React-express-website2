
import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../apiConfig.js";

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
// There is currently no organizer event-edit UI (ManageEvents only
// creates and publishes/unpublishes), so this service has no caller
// yet; it is kept ready for one. expectedEventVersion is required by
// the server: pass the eventVersion from the event data that was
// loaded (as the third argument, or as eventData.expectedEventVersion
// / eventData.eventVersion). A stale version is rejected with
// 409 STALE_EVENT_VERSION plus currentEvent, so the caller can reload
// the current event and show the server message; an identical retry
// returns 200 with unchanged: true and does not bump eventVersion,
// while a real change bumps eventVersion and writes an audit record.
// Capacity cannot be reduced below the confirmed count, and edits are
// locked after results publication or once attendance has opened;
// those rejections carry the server message for the caller to show.
export const updateEvent = async (
    eventId,
    eventData,
    expectedEventVersion
) => {
    const { eventVersion, ...updateData } = eventData || {};

    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}`,
        {
            ...updateData,
            expectedEventVersion:
                expectedEventVersion ??
                updateData.expectedEventVersion ??
                eventVersion ??
                0
        },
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
// Passing eventId adds required-seat suitability for each venue.
export const getSchedulingOptions = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/scheduling-options${eventId ? `?eventId=${eventId}` : ''}`,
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
// expectedAttendanceVersion is required by the server: pass the
// attendanceVersion from the attendance record that was loaded. It
// guards against overwriting a record that changed since it was
// loaded (the server answers 409 with currentAttendance). It is
// always sent; 0 is the version of a freshly opened record.
export const updateEventAttendance = async (
    eventId,
    updates,
    expectedAttendanceVersion
) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/attendance`,
        {
            updates,
            expectedAttendanceVersion: expectedAttendanceVersion ?? 0
        },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Finalize Event Attendance
// expectedAttendanceVersion is required by the server: pass the
// attendanceVersion from the attendance record that was loaded. It
// guards against finalizing a record that changed since it was
// loaded (the server answers 409 with currentAttendance). It is
// always sent; 0 is the version of a freshly opened record.
export const finalizeEventAttendance = async (
    eventId,
    expectedAttendanceVersion
) => {
    const response = await axios.put(
        `${BASE_URL}/organizer/events/${eventId}/attendance/finalize`,
        { expectedAttendanceVersion: expectedAttendanceVersion ?? 0 },
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Evaluation Progress (submitted counts only, never scores)
export const getEvaluationProgress = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/${eventId}/evaluation-progress`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get Organizer Results Readiness / Published Versions
export const getEventResults = async (eventId) => {
    const response = await axios.get(
        `${BASE_URL}/organizer/events/${eventId}/results`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Publish Competition Results (locks evaluations; a repeat publish
// replays idempotently instead of creating a duplicate)
export const publishEventResults = async (eventId) => {
    const response = await axios.post(
        `${BASE_URL}/organizer/events/${eventId}/results/publish`,
        {},
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
