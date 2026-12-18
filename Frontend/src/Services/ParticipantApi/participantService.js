
import axios from "axios";

const BASE_URL = "https://react-express-website2.onrender.com/api";

// Get Authentication Token
const getToken = () => {
    return localStorage.getItem("token");
};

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
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Update Participant Profile
export const updateParticipantProfile = async (profileData) => {
    const response = await axios.put(
        `${BASE_URL}/participant/profile`,
        profileData,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};

// Get My Registered Events
export const getMyRegistrations = async () => {
    const response = await axios.get(
        `${BASE_URL}/participant/registrations`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
