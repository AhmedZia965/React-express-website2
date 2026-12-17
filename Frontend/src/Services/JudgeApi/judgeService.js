
import axios from "axios";

const BASE_URL = "http://localhost:3000/api";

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
