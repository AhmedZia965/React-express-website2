import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { createApp } from "./app.js";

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
        console.error("Error connecting to MongoDB:", error);
    });

export default app;
