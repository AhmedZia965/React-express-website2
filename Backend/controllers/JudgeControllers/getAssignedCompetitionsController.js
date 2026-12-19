import Event from "../../models/Event.js";
import Attendance from "../../models/Attendance.js";
import Evaluation from "../../models/Evaluation.js";
import CompetitionResult from "../../models/CompetitionResult.js";
import {
    competitionSummary,
    idString,
    sendEvaluationError
} from "../../utils/evaluations.js";

const getAssignedCompetitions = async (req, res) => {
    try {
        const events = await Event.find({
            format: "Competition",
            isScheduled: true,
            isCancelled: { $ne: true },
            assignedJudges: req.user._id
        })
            .populate("venue", "code name capacity")
            .sort({ festivalDay: 1, sessionStart: 1, code: 1 });

        const eventIds = events.map((event) => event._id);
        const [attendances, ownEvaluations, publishedResults] =
            await Promise.all([
                Attendance.find({ event: { $in: eventIds } }),
                Evaluation.find({
                    event: { $in: eventIds },
                    judge: req.user._id
                }),
                CompetitionResult.find({ event: { $in: eventIds } })
                    .select("event version")
                    .sort({ version: 1 })
            ]);
        const publicationByEvent = new Map();
        for (const result of publishedResults) {
            publicationByEvent.set(idString(result.event), {
                resultsPublished: true,
                currentVersion: result.version
            });
        }
        const attendanceByEvent = new Map(
            attendances.map((attendance) => [
                idString(attendance.event),
                attendance
            ])
        );

        const competitions = events.map((event) =>
            competitionSummary(
                event,
                attendanceByEvent.get(idString(event)) || null,
                ownEvaluations.filter(
                    (evaluation) =>
                        idString(evaluation.event) === idString(event)
                ),
                publicationByEvent.get(idString(event)) || null
            )
        );

        return res.status(200).json({
            success: true,
            count: competitions.length,
            competitions
        });
    } catch (error) {
        return sendEvaluationError(
            res,
            error,
            "Failed to retrieve assigned competitions."
        );
    }
};

export default getAssignedCompetitions;
