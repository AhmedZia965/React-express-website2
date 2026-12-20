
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
    const [searchParams] = useSearchParams();
    const contextEventId = searchParams.get('eventId') || '';

    const [teams, setTeams] = useState([]);
    const [allTeams, setAllTeams] = useState([]);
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
        setValue,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(submitSchema),
        defaultValues: {
            teamId: '',
            confirmSubmission: false
        }
    });

    const selectedTeamId = watch('teamId');

    // Login/register return the account id as `id`, not `_id`. Gating the
    // first fetch on `user._id` meant it never ran and the page stayed on
    // "Loading your teams..." forever. AuthContext now normalizes both,
    // and this page accepts either shape and always clears loading.
    const currentUserId = user?._id || user?.id || null;

    const fetchTeams = useCallback(async () => {
        if (!currentUserId) {
            setTeams([]);
            setAllTeams([]);
            setError('Please log in again to load your teams.');
            setLoading(false);
            return;
        }

        try {
            setLoading(true);
            setError('');

            const response = await getMyTeams();

            if (response && response.success === false) {
                throw new Error(
                    response.message || 'Failed to load your teams.'
                );
            }

            const fetchedTeams = response.teams || [];
            setAllTeams(fetchedTeams);

            const myDraftTeams = fetchedTeams.filter(team => {
                const captainId = team.captain?._id || team.captain;
                const teamEventId = team.event?._id || team.event;

                return (
                    team.status === 'Draft' &&
                    captainId?.toString() === currentUserId.toString() &&
                    (!contextEventId ||
                        teamEventId?.toString() === contextEventId)
                );
            });

            setTeams(myDraftTeams);
            if (contextEventId && myDraftTeams.length === 1) {
                setValue('teamId', myDraftTeams[0]._id);
            }
        } catch (err) {
            setTeams([]);
            setAllTeams([]);
            setError(
                extractServerMessage(err, 'Failed to load your teams.')
            );
        } finally {
            setLoading(false);
        }
    }, [currentUserId, contextEventId, setValue]);

    useEffect(() => {
        fetchTeams();
    }, [fetchTeams]);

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

    const contextTeam = contextEventId
        ? allTeams.find(
            team => String(team.event?._id || team.event) === contextEventId
        )
        : null;
    const contextCompetitionLabel = contextTeam?.event
        ? `${contextTeam.event.code || ''} ${contextTeam.event.title || ''}`.trim()
        : '';
    const createTeamPath = contextEventId
        ? `/participant/create-team?eventId=${contextEventId}`
        : '/participant/create-team';
    const invitePath = contextEventId
        ? `/participant/invite-team-member?eventId=${contextEventId}` +
          (contextTeam ? `&teamId=${contextTeam._id}` : '')
        : '/participant/invite-team-member';

    const selectedTeamSize = selectedTeam?.members?.length || 0;
    const selectedTeamSizeValid =
        selectedTeamSize >= 2 && selectedTeamSize <= 4;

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

                    <section
                        className="submit-team-steps"
                        aria-label="How team registration works"
                    >
                        <h2>How team registration works</h2>
                        <ol>
                            <li>
                                <strong>Create a team</strong> for an open
                                competition. You become its captain and
                                first member.
                            </li>
                            <li>
                                <strong>Invite members</strong> by email.
                                A submitted team needs 2 to 4 accepted
                                members in total, including you.
                            </li>
                            <li>
                                <strong>Members accept</strong> their
                                invitations. Pending invitations do not
                                count towards the roster.
                            </li>
                            <li>
                                <strong>Submit the entry here.</strong> The
                                roster and captaincy lock at submission.
                                If a place is available and everyone is
                                eligible the team is confirmed; otherwise
                                it joins the waiting list.
                            </li>
                        </ol>
                        <div className="submit-team-step-links">
                            <Link to={createTeamPath}>
                                Create a team
                            </Link>
                            <Link to={invitePath}>
                                Invite members
                            </Link>
                            <Link to="/participant/invitations">
                                My invitations
                            </Link>
                        </div>
                    </section>

                    {error && (
                        <div className="submit-team-message error" role="alert">
                            {error}{' '}
                            <button
                                type="button"
                                className="submit-team-retry"
                                onClick={fetchTeams}
                                disabled={loading}
                            >
                                Retry loading teams
                            </button>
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
                            <h3>
                                {contextTeam
                                    ? 'Your Team For This Competition'
                                    : 'No Draft Teams Available'}
                            </h3>

                            {contextTeam ? (
                                <p>
                                    <strong>{contextTeam.teamName}</strong>
                                    {contextCompetitionLabel
                                        ? ` — ${contextCompetitionLabel}`
                                        : ''}
                                    {' '}is currently{' '}
                                    <strong>{contextTeam.status}</strong>{' '}
                                    with {contextTeam.members?.length || 0}{' '}
                                    accepted member
                                    {(contextTeam.members?.length || 0) === 1 ? '' : 's'}.
                                    {contextTeam.status === 'Draft'
                                        ? ' Only its captain can submit this entry.'
                                        : ' This entry has already been submitted; see My Schedule for its status.'}
                                </p>
                            ) : (
                                <p>
                                    {contextEventId
                                        ? 'You do not have a team for the competition you selected yet. Create one first — you will automatically become its captain — then invite at least one member (2 to 4 accepted members in total), wait for them to accept, and come back here to submit.'
                                        : 'You do not have a draft team that you captain. Create a team for an open competition first, invite at least one member (2 to 4 accepted members in total), wait for them to accept, then come back here to submit the entry. Teams you only belong to as a member are submitted by their captain.'}
                                </p>
                            )}

                            <div className="submit-team-step-links">
                                <Link to={createTeamPath}>
                                    Create a team
                                </Link>
                                <Link to={invitePath}>
                                    Invite members
                                </Link>
                                <Link to="/participant/invitations">
                                    My invitations
                                </Link>
                            </div>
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

                            {selectedTeam && !selectedTeamSizeValid && (
                                <div
                                    className="submit-team-message error"
                                    role="alert"
                                >
                                    This team has {selectedTeamSize}{' '}
                                    accepted member
                                    {selectedTeamSize === 1 ? '' : 's'}.
                                    A submitted team needs 2 to 4 accepted
                                    members, including the captain.{' '}
                                    <Link to={invitePath}>
                                        Invite members
                                    </Link>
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
                                disabled={
                                    submitting ||
                                    !selectedTeamId ||
                                    !selectedTeamSizeValid
                                }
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
