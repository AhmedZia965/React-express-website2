
import Event from "../../models/Event.js";
import Attendance from "../../models/Attendance.js";

const getEventAttendance = async (req, res) => {
    try {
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

        const attendance = await Attendance.findOne({
            event: event._id
        })
            .populate(
                "entries.invoice",
                "status amountDue amountPaid balanceDue"
            )
            .populate(
                "entries.members.markedBy",
                "name email"
            )
            .populate(
                "openedBy",
                "name email"
            )
            .populate(
                "finalizedBy",
                "name email"
            );

        if (!attendance) {
            return res.status(404).json({
                success: false,
                message: "Attendance has not been opened for this event."
            });
        }

        const entries = attendance.entries.map(entry => {
            const invoice = entry.invoice;

            const isFullyPaid =
                invoice?.status === "Paid" &&
                invoice?.balanceDue === 0;

            const members = entry.members.map(member => ({
                participant: member.participant,
                name: member.name,
                email: member.email,
                status: member.status,
                markedAt: member.markedAt,
                markedBy: member.markedBy,
                canBeMarkedPresent: isFullyPaid
            }));

            return {
                registrationId: entry.registration,
                invoiceId: invoice?._id || null,
                entryType: entry.entryType,
                teamName: entry.teamName,
                payment: {
                    status: invoice?.status || "Missing",
                    amountDue: invoice?.amountDue ?? null,
                    amountPaid: invoice?.amountPaid ?? null,
                    balanceDue: invoice?.balanceDue ?? null,
                    isFullyPaid
                },
                members
            };
        });

        const allMembers = entries.flatMap(entry => entry.members);

        const summary = {
            totalEntries: entries.length,
            totalParticipants: allMembers.length,
            present: allMembers.filter(
                member => member.status === "Present"
            ).length,
            absent: allMembers.filter(
                member => member.status === "Absent"
            ).length,
            pending: allMembers.filter(
                member => member.status === "Pending"
            ).length,
            unpaidEntries: entries.filter(
                entry => !entry.payment.isFullyPaid
            ).length
        };

        return res.status(200).json({
            success: true,
            attendance: {
                id: attendance._id,
                eventId: event._id,
                eventCode: attendance.eventCode,
                eventTitle: attendance.eventTitle,
                openedBy: attendance.openedBy,
                openedAt: attendance.openedAt,
                schedule: attendance.scheduleSnapshot,
                entries,
                summary,
                isFinalized: attendance.isFinalized,
                finalizedBy: attendance.finalizedBy,
                finalizedAt: attendance.finalizedAt
            }
        });

    } catch (error) {
        console.error("Get event attendance error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve event attendance."
        });
    }
};

export default getEventAttendance;
