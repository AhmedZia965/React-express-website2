
import { useState, useEffect, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';

import {
    getMyTeams,
    leaveTeam
} from '../../Services/ParticipantApi/participantService';

import './LeaveTeam.css';

const leaveSchema = z.object({
    teamId: z.string().min(1, 'Please select a team.'),
    confirmLeave: z.boolean().refine(
        value => value === true,
        'Please confirm before leaving the team.'
    )
});

const LeaveTeam = () => {
    const { user } = useAuth();

    const [teams, setTeams] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(leaveSchema),
        defaultValues: {
            teamId: '',
            confirmLeave: false
        }
    });

    const fetchTeams = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            const response = await getMyTeams();

            const myTeams = (response.teams || []).filter(team => {
                const captainId = team.captain?._id || team.captain;

                const isMember = team.members?.some(member => {
                    const participantId =
                        member.participant?._id || member.participant;

                    return participantId?.toString() ===
                        user?._id?.toString();
                });

                return (
                    team.status === 'Draft' &&
                    team.rosterLocked === false &&
                    captainId?.toString() !== user?._id?.toString() &&
                    isMember
                );
            });

            setTeams(myTeams);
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

    const onSubmit = async data => {
        try {
            setSubmitting(true);
            setError('');
            setSuccess('');

            const response = await leaveTeam(data.teamId);

            setSuccess(response.message);

            reset();

            await fetchTeams();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to leave the team.'
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="leave-team-page">
                <div className="leave-team-container">

                    <div className="leave-team-header">
                        <h1>Leave Team</h1>

                        <p>
                            Leave a team you have joined before its
                            registration is submitted.
                        </p>
                    </div>

                    {error && (
                        <div className="leave-team-message error">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div className="leave-team-message success">
                            {success}
                        </div>
                    )}

                    {loading ? (
                        <div className="leave-team-empty">
                            Loading your teams...
                        </div>
                    ) : teams.length === 0 ? (
                        <div className="leave-team-empty">
                            <h3>No Available Teams</h3>

                            <p>
                                You have no unlocked Draft teams that
                                you can currently leave. Captains must
                                transfer captaincy before leaving.
                            </p>
                        </div>
                    ) : (
                        <form
                            className="leave-team-form"
                            onSubmit={handleSubmit(onSubmit)}
                        >
                            <div className="leave-team-field">
                                <label htmlFor="teamId">
                                    Select Team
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
                                    <span className="leave-team-error">
                                        {errors.teamId.message}
                                    </span>
                                )}
                            </div>

                            <div className="leave-team-warning">
                                <strong>Before you leave</strong>

                                <p>
                                    You will be removed from the selected
                                    team's accepted member list.
                                </p>

                                <p>
                                    If you are the captain, you must
                                    transfer captaincy before leaving.
                                    Submitted or locked teams cannot be
                                    changed.
                                </p>
                            </div>

                            <div className="leave-team-confirm">
                                <input
                                    type="checkbox"
                                    id="confirmLeave"
                                    {...register('confirmLeave')}
                                />

                                <label htmlFor="confirmLeave">
                                    I understand and confirm that I want
                                    to leave this team.
                                </label>
                            </div>

                            {errors.confirmLeave && (
                                <span className="leave-team-error">
                                    {errors.confirmLeave.message}
                                </span>
                            )}

                            <button
                                type="submit"
                                disabled={submitting}
                            >
                                {submitting
                                    ? 'Leaving Team...'
                                    : 'Leave Team'}
                            </button>
                        </form>
                    )}

                </div>
            </main>

            <Footer />
        </>
    );
};

export default LeaveTeam;
