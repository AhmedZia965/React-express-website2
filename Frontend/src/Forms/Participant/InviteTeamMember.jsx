
import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';
import {
    getMyTeams,
    inviteTeamMember
} from '../../Services/ParticipantApi/participantService';

import './InviteTeamMember.css';

const invitationSchema = z.object({
    teamId: z.string().min(1, 'Please select a team.'),

    email: z.string()
        .trim()
        .email('Please enter a valid participant email address.')
});

function InviteTeamMember() {

    const { user, isAuthenticated, role } = useAuth();
    const [searchParams] = useSearchParams();
    const contextEventId = searchParams.get('eventId') || '';
    const contextTeamId = searchParams.get('teamId') || '';
    const currentUserId = String(user?._id || user?.id || '');

    const [teams, setTeams] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        watch,
        setValue,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(invitationSchema),
        defaultValues: {
            teamId: '',
            email: ''
        }
    });

    const selectedTeamId = watch('teamId');

    // Fetch teams belonging to the participant
    const fetchTeams = useCallback(async () => {
        try {
            setIsLoading(true);

            const response = await getMyTeams();

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to retrieve your teams.'
                );
            }

            const fetchedTeams = response.teams || [];
            setTeams(fetchedTeams);

            const contextTeam = fetchedTeams.find((team) =>
                (contextTeamId && team._id === contextTeamId) ||
                (contextEventId &&
                    String(team.event?._id || team.event) === contextEventId)
            );
            if (contextTeam) {
                setValue('teamId', contextTeam._id);
            }

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                error.message ||
                'Unable to load your teams.'
            );

            setMessageType('error');

        } finally {
            setIsLoading(false);
        }
    }, [contextEventId, contextTeamId, setValue]);

    useEffect(() => {
        fetchTeams();
    }, [fetchTeams]);

    // Invite Team Member
    const onSubmit = async (formData) => {

        try {
            setIsSubmitting(true);
            setMessage('');
            setMessageType('');

            const response = await inviteTeamMember(
                formData.teamId,
                {
                    email: formData.email.trim().toLowerCase()
                }
            );

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to send invitation.'
                );
            }

            setMessage(
                response.message || 'Team invitation sent successfully.'
            );

            setMessageType('success');

            reset({
                teamId: formData.teamId,
                email: ''
            });

            await fetchTeams();

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                error.message ||
                'Unable to send invitation.'
            );

            setMessageType('error');

        } finally {
            setIsSubmitting(false);
        }
    };

    const eligibleTeams = teams.filter((team) =>
        team.status === 'Draft' &&
        String(team.captain?._id || team.captain) === currentUserId &&
        (!contextEventId ||
            String(team.event?._id || team.event) === contextEventId)
    );
    const contextTeam = contextEventId
        ? teams.find(
            (team) => String(team.event?._id || team.event) === contextEventId
        )
        : null;

    const selectedTeam = teams.find(
        team => team._id === selectedTeamId
    );

    const getPendingCount = (team) => {
        return team.pendingInvitationCount ?? 0;
    };

    if (!isAuthenticated || role !== 'Participant') {
        return (
            <>
                <Navbar />

                <main className="invite-team-page">
                    <section className="invite-team-card">
                        <h1>Participant Access Required</h1>
                        <p>
                            Please log in with a participant account to
                            invite team members.
                        </p>
                    </section>
                </main>

                <Footer />
            </>
        );
    }

    return (
        <>
            <Navbar />

            <main className="invite-team-page">

                <section className="invite-team-card">

                    <div className="invite-team-header">
                        <span>TEAM MANAGEMENT</span>
                        <h1>Invite Team Members</h1>

                        <p>
                            Invite registered participants to join your
                            competition team.
                        </p>
                    </div>

                    {message && (
                        <div className={`invite-team-message ${messageType}`}>
                            {message}
                        </div>
                    )}

                    {isLoading ? (
                        <div className="invite-team-empty">
                            Loading your teams...
                        </div>
                    ) : eligibleTeams.length === 0 ? (
                        <div className="invite-team-empty">
                            <h3>No Team To Invite From</h3>
                            <p>
                                {contextTeam
                                    ? `Your team ${contextTeam.teamName} for this competition is ${contextTeam.status}, so invitations are no longer open.`
                                    : contextEventId
                                        ? 'You do not have a draft team for the competition you selected yet. Create one first — you will automatically become its captain.'
                                        : "You don't currently have a draft team that you captain. Create a competition team first."}
                            </p>
                            {!contextTeam && (
                                <p>
                                    <Link
                                        to={contextEventId
                                            ? `/participant/create-team?eventId=${contextEventId}`
                                            : '/participant/create-team'}
                                    >
                                        Create a team
                                    </Link>
                                </p>
                            )}
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit(onSubmit)}>

                            <div className="invite-team-form-group">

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

                                    {eligibleTeams
                                        .map(team => (
                                            <option
                                                key={team._id}
                                                value={team._id}
                                            >
                                                {team.teamName} - {team.event?.code}
                                            </option>
                                        ))}
                                </select>

                                {errors.teamId && (
                                    <p className="invite-team-error">
                                        {errors.teamId.message}
                                    </p>
                                )}

                            </div>

                            {selectedTeam && (
                                <div className="invite-team-information">

                                    <h3>{selectedTeam.teamName}</h3>

                                    <p>
                                        <strong>Competition:</strong>{' '}
                                        {selectedTeam.event?.code} -{' '}
                                        {selectedTeam.event?.title}
                                    </p>

                                    <p>
                                        <strong>Current Members:</strong>{' '}
                                        {selectedTeam.members?.length || 0} / 4
                                    </p>

                                    <p>
                                        <strong>Pending Invitations:</strong>{' '}
                                        {getPendingCount(selectedTeam)}
                                    </p>

                                </div>
                            )}

                            <div className="invite-team-form-group">

                                <label htmlFor="email">
                                    Participant Email
                                </label>

                                <input
                                    id="email"
                                    type="email"
                                    placeholder="Enter registered participant email"
                                    {...register('email')}
                                />

                                {errors.email && (
                                    <p className="invite-team-error">
                                        {errors.email.message}
                                    </p>
                                )}

                                <p className="invite-team-hint">
                                    Only registered participant accounts
                                    can be invited.
                                </p>

                            </div>

                            <button
                                type="submit"
                                disabled={isSubmitting || !selectedTeam}
                            >
                                {isSubmitting
                                    ? 'Sending Invitation...'
                                    : 'Send Invitation'}
                            </button>

                        </form>
                    )}

                </section>

            </main>

            <Footer />
        </>
    );
}

export default InviteTeamMember;
