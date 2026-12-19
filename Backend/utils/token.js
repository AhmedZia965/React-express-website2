import jwt from "jsonwebtoken";
import { requireJwtSecret } from "./environment.js";

const generateToken = (user) => {
    return jwt.sign(
        {
            id: user._id,
            role: user.role
        },
        requireJwtSecret(),
        {
            expiresIn: process.env.JWT_EXPIRES_IN || "1d",
            algorithm: "HS256"
        }
    );
};

export default generateToken;
