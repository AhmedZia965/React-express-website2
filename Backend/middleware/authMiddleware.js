
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { requireJwtSecret } from "../utils/environment.js";

const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please sign in."
            });
        }

        const token = authHeader.split(" ")[1];

        const decoded = jwt.verify(token, requireJwtSecret(), { algorithms: ["HS256"] });

        const user = await User.findById(decoded.id);

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User account not found."
            });
        }

        req.user = user;

        next();

    } catch (error) {
        if (error.code === "SERVER_CONFIGURATION_ERROR") {
            console.error("Authentication configuration error:", error.message);
            return res.status(500).json({
                success: false,
                code: "SERVER_CONFIGURATION_ERROR",
                message: "Authentication is not configured correctly."
            });
        }
        return res.status(401).json({
            success: false,
            message: "Invalid or expired authentication token."
        });
    }
};

export default authMiddleware;
