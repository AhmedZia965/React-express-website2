
import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../apiConfig.js";

// Get Authentication Token
const getToken = () => {
    return localStorage.getItem("token");
};

// Get Judge Profile
export const getJudgeProfile = async () => {
    const response = await axios.get(
        `${BASE_URL}/judge/profile`,
        {
            headers: {
                Authorization: `Bearer ${getToken()}`
            }
        }
    );

    return response.data;
};
