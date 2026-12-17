
import axios from "axios";

const BASE_URL = "https://react-express-website2.onrender.com/api";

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
