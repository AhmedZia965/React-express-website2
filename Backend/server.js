import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { createApp } from "./app.js";
import { validateEnvironment } from "./utils/environment.js";

const problems = validateEnvironment();
if (problems.length > 0) {
    // Names only, never values.
    console.error(
        `Server configuration error: ${problems.join("; ")}. ` +
        "Set the variables in the deployment environment and restart."
    );
    process.exit(1);
}

const app = createApp();
const PORT = process.env.PORT || 3000;

// Connect MongoDB before starting server
mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
        console.log("Connected to MongoDB");

        app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
        });
    })
    .catch((error) => {
        console.error("Error connecting to MongoDB:", error.message);
        process.exit(1);
    });

export default app;
