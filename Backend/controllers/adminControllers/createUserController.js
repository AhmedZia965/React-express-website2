
import User from "../../models/User.js";

const createUser = async (req, res) => {
    try {
        const { name, email, password, role } = req.body;

        if (!name || !email || !password || !role) {
            return res.status(400).json({
                success: false,
                message: "Please provide all required fields."
            });
        }

        if (!["Organizer", "Judge"].includes(role)) {
            return res.status(400).json({
                success: false,
                message: "Admin can only create Organizer or Judge accounts."
            });
        }

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid name."
            });
        }

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email."
            });
        }

        if (
            typeof password !== "string" ||
            password.trim().length < 8
        ) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 non-space characters."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists."
            });
        }

        const user = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password,
            role
        });

        return res.status(201).json({
            success: true,
            message: `${role} account created successfully.`,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists."
            });
        }

        console.error("Create user error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create user."
        });
    }
};

export default createUser;
