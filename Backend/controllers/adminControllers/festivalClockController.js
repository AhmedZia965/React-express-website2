
import mongoose from "mongoose";
import Festival from "../../models/Festival.js";
import processFestivalClock from "./processFestivalClockController.js";

const getFestivalClock = async (req, res) => {
    try {
        const festival = await Festival.findOne();

        if (!festival) {
            return res.status(404).json({
                success: false,
                message: "Festival has not been configured."
            });
        }

        return res.status(200).json({
            success: true,
            festivalClock: festival.festivalClock
        });

    } catch (error) {
        console.error("Get festival clock error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve festival clock."
        });
    }
};

const advanceFestivalClock = async (req, res) => {
    const { festivalClock } = req.body;

    if (!festivalClock) {
        return res.status(400).json({
            success: false,
            message: "Please provide the new festival clock time."
        });
    }

    const newClock = new Date(festivalClock);

    if (Number.isNaN(newClock.getTime())) {
        return res.status(400).json({
            success: false,
            message: "Invalid festival clock time."
        });
    }

    if (newClock.getSeconds() !== 0 || newClock.getMilliseconds() !== 0) {
        return res.status(400).json({
            success: false,
            message: "Festival clock must use minute precision."
        });
    }

    const session = await mongoose.startSession();

    try {
        let processingResult;

        await session.withTransaction(async () => {

            // Lock the festival against simultaneous allowance changes.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                const error = new Error("Festival has not been configured.");
                error.statusCode = 404;
                throw error;
            }

            const festival = await Festival.findOne().session(session);

            if (!festival) {
                const error = new Error("Festival has not been configured.");
                error.statusCode = 404;
                throw error;
            }

            const oldClock = festival.festivalClock;

            // The clock cannot move beyond the final festival day.
            const festivalEndExclusive = new Date(festival.endDate);
            festivalEndExclusive.setUTCDate(
                festivalEndExclusive.getUTCDate() + 1
            );

            if (newClock >= festivalEndExclusive) {
                const error = new Error(
                    "Festival clock cannot advance beyond the festival end date."
                );
                error.statusCode = 400;
                throw error;
            }

            if (newClock < oldClock) {
                const error = new Error(
                    "Festival clock can only move forward."
                );
                error.statusCode = 400;
                throw error;
            }

            if (newClock.getTime() === oldClock.getTime()) {
                // Identical retry: the recorded clock is already at
                // the requested time, so no processing repeats.
                processingResult = {
                    processedEvents: 0,
                    expiredInvitations: 0,
                    expiredEntries: 0,
                    promotedEntries: 0,
                    promotedDetails: [],
                    idempotentReplay: true
                };
                return;
            }

            // Process every event closing time crossed by this advance.
            processingResult = await processFestivalClock(
                oldClock,
                newClock,
                session
            );

            // Update the clock only after processing succeeds.
            festival.festivalClock = newClock;
            await festival.save({ session });
        });

        return res.status(200).json({
            success: true,
            message: processingResult?.idempotentReplay
                ? "Festival clock is already at the requested time."
                : "Festival clock advanced successfully.",
            idempotentReplay: Boolean(processingResult?.idempotentReplay),
            festivalClock: newClock,
            processing: processingResult
        });

    } catch (error) {
        console.error("Advance festival clock error:", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Failed to advance festival clock."
        });

    } finally {
        await session.endSession();
    }
};

export { getFestivalClock, advanceFestivalClock };
