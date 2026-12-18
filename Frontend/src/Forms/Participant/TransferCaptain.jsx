
import { useState, useEffect, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';

import {
    getMyTeams,
    transferCaptain
} from '../../Services/ParticipantApi/participantService';

import './TransferCaptain.css';

const transferSchema = z.object({
    teamId: z.string().min(1, 'Please select a team.'),
    newCaptainId: z.string().min(1, 'Please select a new captain.')
});

const TransferCaptain = () => {
    const { user } = useAuth();

    const [teams, setTeams] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const {
        register,
        handleSubmit,
        watch,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(transferSchema),
        defaultValues: {
            teamId: '',
            newCaptainId: ''
        }
    });

    const selectedTeamId = watch('teamId');

    const fetchTeams = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            const response = await getMyTeams();

            const captainTeams = (response.teams || []).filter(team => {
                const captainId = team.captain?._id || team.captain;

                return (
                    team.status === 'Draft' &&
                    team.rosterLocked === false &&
                    captainId?.toString() === user?._id?.toString()
                );
            });

            setTeams(captainTeams);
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

    const selectedTeam = teams.find(
        team => team._id === selectedTeamId
    );

    const onSubmit = async data => {
        try {
            setSubmitting(true);
            setError('');
            setSuccess('');

            const response = await transferCaptain(
                data.teamId,
                {
                    newCaptainId: data.newCaptainId
                }
            );

            setSuccess(response.message);

            reset();

            await fetchTeams();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Failed to transfer team captaincy.'
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="transfer-captain-page">
                <div className="transfer-captain-container">

                    <div className="transfer-captain-header">
                        <h1>Transfer Team Captain</h1>

                        <p>
                            Transfer leadership of your team to another
                            accepted team member.
                        </p>
                    </div>

                    {error && (
                        <div className="transfer-captain-message error">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div className="transfer-captain-message success">
                            {success}
                        </div>
                    )}

                    {loading ? (
                        <div className="transfer-captain-empty">
                            Loading your teams...
                        </div>
                    ) : teams.length === 0 ? (
                        <div className="transfer-captain-empty">
                            <h3>No Teams Available</h3>

                            <p>
                                You do not have any unlocked Draft teams
                                where you can transfer captaincy.
                            </p>
                        </div>
                    ) : (
                        <form
                            className="transfer-captain-form"
                            onSubmit={handleSubmit(onSubmit)}
                        >
                            <div className="transfer-captain-field">
                                <label htmlFor="teamId">
                                    Select Your Team
                                </label>

                                <select
                                    id="teamId"
                                    {...register('teamId', {
                                        onChange: () => {
                                            reset({
                                                teamId: watch('teamId'),
                                                newCaptainId: ''
                                            });
                                            setError('');
                                            setSuccess('');
                                        }
                                    })}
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
                                    <span className="transfer-captain-error">
                                        {errors.teamId.message}
                                    </span>
                                )}
                            </div>

                            {selectedTeam && (
                                <>
                                    <div className="transfer-captain-details">
                                        <h3>Team Details</h3>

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
                                            <span>Current Captain</span>
                                            <strong>
                                                {selectedTeam.captain?.name ||
                                                    user?.name ||
                                                    'Current Captain'}
                                            </strong>
                                        </div>
                                    </div>

                                    <div className="transfer-captain-field">
                                        <label htmlFor="newCaptainId">
                                            Select New Captain
                                        </label>

                                        <select
                                            id="newCaptainId"
                                            {...register('newCaptainId')}
                                        >
                                            <option value="">
                                                Choose an accepted member
                                            </option>

                                            {selectedTeam.members
                                                ?.filter(member => {
                                                    const participantId =
                                                        member.participant?._id ||
                                                        member.participant;

                                                    return (
                                                        participantId?.toString() !==
                                                        (selectedTeam.captain?._id ||
                                                            selectedTeam.captain)?.toString()
                                                    );
                                                })
                                                .map(member => (
                                                    <option
                                                        key={
                                                            member.participant?._id ||
                                                            member.participant
                                                        }
                                                        value={
                                                            member.participant?._id ||
                                                            member.participant
                                                        }
                                                    >
                                                        {member.participant?.name ||
                                                            member.participant?.email ||
                                                            'Team Member'}
                                                    </option>
                                                ))}
                                        </select>

                                        {errors.newCaptainId && (
                                            <span className="transfer-captain-error">
                                                {errors.newCaptainId.message}
                                            </span>
                                        )}
                                    </div>

                                    <div className="transfer-captain-warning">
                                        <strong>Important:</strong>

                                        <p>
                                            The selected accepted member will
                                            become the new team captain.
                                            You will no longer have captain
                                            permissions for this team.
                                        </p>

                                        <p>
                                            Captaincy can only be transferred
                                            while the team is still a Draft
                                            and its roster is unlocked.
                                        </p>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={submitting}
                                    >
                                        {submitting
                                            ? 'Transferring...'
                                            : 'Transfer Captaincy'}
                                    </button>
                                </>
                            )}
                        </form>
                    )}

                </div>
            </main>

            <Footer />
        </>
    );
};

export default TransferCaptain;
