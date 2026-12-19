
import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';

import {
    getMyTeams,
    submitTeamEntry,
    formatRegistrationError,
    extractServerMessage
} from '../../Services/ParticipantApi/participantService';

import './SubmitTeamEntry.css';

const submitSchema = z.object({
    teamId: z.string().min(1, 'Please select a team.'),
    confirmSubmission: z.boolean().refine(
        value => value === true,
        'Please confirm before submitting your team.'
    )
});

const SubmitTeamEntry = () => {
    const { user } = useAuth();

    const [teams, setTeams] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [successType, setSuccessType] = useState('success');

    const {
        register,
        handleSubmit,
        watch,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(submitSchema),
        defaultValues: {
            teamId: '',
            confirmSubmission: false
        }
    });

    const selectedTeamId = watch('teamId');

    const fetchTeams = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            const response = await getMyTeams();

            const myDraftTeams = (response.teams || []).filter(team => {
                const captainId = team.captain?._id || team.captain;

                return (
                    team.status === 'Draft' &&
                    captainId?.toString() === user?._id?.toString()
                );
            });

            setTeams(myDraftTeams);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to load your teams.'
            );
        } finally {
            setLoading(false);
        }
    }, [user]);

    useEffect(() => {
        if (user?._id) {
            fetchTeams();
        }
    }, [user, fetchTeams]);

    const onSubmit = async (data) => {
        try {
            setSubmitting(true);
            setError('');
            setSuccess('');

            const response = await submitTeamEntry(data.teamId);

            if (response && response.success === false) {
                setError(formatRegistrationError(
                    response,
                    'Failed to submit your team entry.'
                ));
                return;
            }

            const entry = response.entry || response.registration || {};
            const status = entry.status;
            const serverMessage = extractServerMessage(response, '');
            const queuePosition =
                entry.queuePosition ??
                entry.waitingPosition ??
                response.queuePosition;
            const details = [
                entry.teamName ? `Team: ${entry.teamName}` : '',
                entry.eventCode ? `Competition: ${entry.eventCode}` : '',
                status ? `Status: ${status}` : '',
                queuePosition !== null && queuePosition !== undefined
                    ? `Queue position: #${queuePosition}`
                    : ''
            ].filter(Boolean).join(' | ');

            if (status === 'Waiting') {
                setSuccessType('waiting');
                setSuccess(
                    'Waiting list — not confirmed yet. ' +
                    (serverMessage ||
                        'Your team has been placed on the waiting list.') +
                    (details ? ` ${details}.` : '')
                );
            } else if (status === 'Confirmed') {
                setSuccessType('success');
                setSuccess(
                    'Confirmed — your team entry is confirmed. ' +
                    serverMessage +
                    (details ? ` ${details}.` : '')
                );
            } else {
                setSuccessType('success');
                setSuccess(
                    (serverMessage || 'Team entry submitted.') +
                    (details ? ` ${details}.` : '')
                );
            }

            reset();

            await fetchTeams();
        } catch (err) {
            setError(formatRegistrationError(
                err,
                'Failed to submit your team entry.'
            ));
        } finally {
            setSubmitting(false);
        }
    };

    const selectedTeam = teams.find(
        team => team._id === selectedTeamId
    );

    return (
        <>
            <Navbar />

            <main className="submit-team-page">
                <div className="submit-team-container">

                    <div className="submit-team-header">
                        <h1>Submit Team Entry</h1>

                        <p>
                            Submit your competition team for registration.
                            Only the team captain can submit the entry.
                        </p>
                    </div>

                    {error && (
                        <div className="submit-team-message error" role="alert">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div
                            className={`submit-team-message ${successType}`}
                            role="status"
                        >
                            {success}{' '}
                            <Link to="/participant/schedule">
                                View My Schedule
                            </Link>
                        </div>
                    )}

                    {loading ? (
                        <div className="submit-team-loading">
                            Loading your teams...
                        </div>
                    ) : teams.length === 0 ? (
                        <div className="submit-team-empty">
                            <h3>No Draft Teams Available</h3>

                            <p>
                                You do not currently have any teams available
                                for submission. Create a team and accept
                                enough invitations before submitting it.
                            </p>
                        </div>
                    ) : (
                        <form
                            className="submit-team-form"
                            onSubmit={handleSubmit(onSubmit)}
                        >
                            <div className="submit-team-field">
                                <label htmlFor="teamId">
                                    Select Your Team
                                </label>

                                <select
                                    id="teamId"
                                    {...register('teamId')}
                                >
                                    <option value="">
                                        Choose a team
                                    </option>

                                    {teams.map(team => (
                                        <option
                                            key={team._id}
                                            value={team._id}
                                        >
                                            {team.teamName} - {
                                                team.event?.code
                                            }
                                        </option>
                                    ))}
                                </select>

                                {errors.teamId && (
                                    <span className="submit-team-error">
                                        {errors.teamId.message}
                                    </span>
                                )}
                            </div>

                            {selectedTeam && (
                                <div className="submit-team-details">
                                    <h3>Team Details</h3>

                                    <div className="submit-team-info">
                                        <div>
                                            <span>Team Name</span>
                                            <strong>
                                                {selectedTeam.teamName}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Competition</span>
                                            <strong>
                                                {selectedTeam.event?.code}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Competition Title</span>
                                            <strong>
                                                {selectedTeam.event?.title}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Accepted Members</span>
                                            <strong>
                                                {selectedTeam.members?.length || 0}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>Current Status</span>
                                            <strong>
                                                {selectedTeam.status}
                                            </strong>
                                        </div>
                                    </div>

                                    <div className="submit-team-roster">
                                        <h4>Team Roster</h4>

                                        {selectedTeam.members?.map(member => (
                                            <div
                                                className="submit-team-member"
                                                key={
                                                    member.participant?._id ||
                                                    member.participant
                                                }
                                            >
                                                <span>
                                                    {member.participant?.name ||
                                                        'Team Member'}
                                                </span>

                                                <span>
                                                    {member.participant?._id?.toString() ===
                                                    (selectedTeam.captain?._id ||
                                                        selectedTeam.captain)?.toString()
                                                        ? 'Captain'
                                                        : 'Member'}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="submit-team-warning">
                                <strong>Important:</strong>

                                <p>
                                    Submitting your team locks its roster and
                                    captaincy. You cannot change team members
                                    while the entry remains active.
                                </p>

                                <p>
                                    If a place is available and all members
                                    meet the eligibility requirements, your
                                    team will be confirmed. Otherwise, it
                                    will be placed on the waiting list.
                                </p>
                            </div>

                            <div className="submit-team-confirm">
                                <input
                                    type="checkbox"
                                    id="confirmSubmission"
                                    {...register('confirmSubmission')}
                                />

                                <label htmlFor="confirmSubmission">
                                    I confirm that the selected team and its
                                    accepted members are correct.
                                </label>
                            </div>

                            {errors.confirmSubmission && (
                                <span className="submit-team-error">
                                    {errors.confirmSubmission.message}
                                </span>
                            )}

                            <button
                                type="submit"
                                disabled={submitting || !selectedTeamId}
                            >
                                {submitting
                                    ? 'Submitting Team...'
                                    : 'Submit Team Entry'}
                            </button>
                        </form>
                    )}

                </div>
            </main>

            <Footer />
        </>
    );
};

export default SubmitTeamEntry;
