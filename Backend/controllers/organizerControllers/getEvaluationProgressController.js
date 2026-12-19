import mongoose from "mongoose";

import Event from "../../models/Event.js";
import Attendance from "../../models/Attendance.js";
import Evaluation from "../../models/Evaluation.js";
import User from "../../models/User.js";
import { evaluateQualification } from "../../utils/attendance.js";
import { idString } from "../../utils/evaluations.js";
import { loadResultVersions, resultsStateDto } from "../../utils/results.js";

// Organizer readiness view: assignment and submitted counts only.
// Individual unpublished scores stay private to their judge authors.
const getEvaluationProgress = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "A valid event ID is required."
            });
        }

        const event = await Event.findOne({
            _id: req.params.id,
            organizer: req.user._id
        });
        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found or you do not own this event."
            });
        }

        const [attendance, evaluations, judges, versions] = await Promise.all([
            Attendance.findOne({ event: event._id }),
            Evaluation.find({ event: event._id }).select(
                "registration judge submittedScores submissionHistory"
            ),
            User.find({ _id: { $in: event.assignedJudges || [] } }).select(
                "name email role"
            ),
            loadResultVersions(event._id)
        ]);

        const submitted = evaluations.filter(
            (evaluation) => evaluation.submittedScores
        );
        const assignmentsFixed = submitted.length > 0;

        const entries = attendance?.isFinalized
            ? (attendance.entries || []).map((entry) => {
                  const qualification = evaluateQualification(
                      entry,
                      event.format,
                      true
                  );
                  const teamSubmitted = submitted.filter(
                      (evaluation) =>
                          idString(evaluation.registration) ===
                          idString(entry.registration)
                  );
                  return {
                      registrationId: idString(entry.registration),
                      teamName: entry.teamName || null,
                      eligibilityStatus: qualification.eligibilityStatus,
                      exclusionReason: qualification.exclusionReason,
                      submittedCount:
                          qualification.eligibilityStatus === "Eligible"
                              ? teamSubmitted.length
                              : 0,
                      requiredCount:
                          qualification.eligibilityStatus === "Eligible"
                              ? (event.assignedJudges || []).length
                              : 0
                  };
              })
            : [];

        const eligibleTeams = entries.filter(
            (entry) => entry.eligibilityStatus === "Eligible"
        );
        const expectedSubmissions =
            eligibleTeams.length * (event.assignedJudges || []).length;
        const submittedSubmissions = eligibleTeams.reduce(
            (total, entry) => total + entry.submittedCount,
            0
        );

        return res.status(200).json({
            success: true,
            progress: {
                eventId: idString(event),
                eventCode: event.code,
                format: event.format,
                attendanceFinalized: Boolean(attendance?.isFinalized),
                assignedJudges: judges.map((judge) => ({
                    id: idString(judge),
                    name: judge.name,
                    email: judge.email,
                    submittedCount: submitted.filter(
                        (evaluation) =>
                            idString(evaluation.judge) === idString(judge)
                    ).length
                })),
                assignmentsFixed,
                eligibleTeamCount: eligibleTeams.length,
                excludedTeamCount: entries.length - eligibleTeams.length,
                expectedSubmissions,
                submittedSubmissions,
                readyForPublication:
                    Boolean(attendance?.isFinalized) &&
                    eligibleTeams.length > 0 &&
                    submittedSubmissions === expectedSubmissions,
                teams: entries,
                // Section 9: publication state and readiness (blockers
                // and missing-evaluation counts only, never scores).
                results: resultsStateDto(event, {
                    attendance,
                    evaluations,
                    versions
                })
            }
        });
    } catch (error) {
        console.error("Get evaluation progress error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve evaluation progress."
        });
    }
};

export default getEvaluationProgress;
