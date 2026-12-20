import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';
import {
    createTeam,
    getMyTeams,
    formatRegistrationError,
    extractServerMessage
} from '../../Services/ParticipantApi/participantService';

import { API_BASE_URL } from '../../Services/apiConfig';

import './CreateTeam.css';

const teamSchema = z.object({
    eventId: z.string().min(1, 'Please select a competition.'),

    teamName: z.string()
        .trim()
        .min(3, 'Team name must contain at least 3 characters.')
        .max(40, 'Team name cannot exceed 40 characters.')
});

const idOf = (value) => String(value?._id || value?.id || value || '');

function CreateTeam() {
    const { user, isAuthenticated, role } = useAuth();
    const [searchParams] = useSearchParams();
    const contextEventId = searchParams.get('eventId') || '';
    const currentUserId = idOf(user);

    const [events, setEvents] = useState([]);
    const [contextEvent, setContextEvent] = useState(null);
    const [teams, setTeams] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');
    const [loadError, setLoadError] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        setValue,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(teamSchema),
        defaultValues: {
            eventId: contextEventId,
            teamName: ''
        }
    });

    useEffect(() => {
        setValue('eventId', contextEventId);
    }, [contextEventId, setValue]);

    const fetchPageData = useCallback(async () => {
        try {
            setIsLoading(true);
            setLoadError('');

            const token = localStorage.getItem('token');
            const authConfig = token
                ? { headers: { Authorization: `Bearer ${token}` } }
                : {};

            const teamsRequest = getMyTeams();
            const eventRequest = contextEventId
                ? fetch(`${API_BASE_URL}/events/${contextEventId}`, authConfig)
                    .then(async (response) => {
                        const data = await response.json().catch(() => ({}));
                        if (!response.ok || !data.success) {
                            throw new Error(
                                data.message || 'Failed to load this competition.'
                            );
                        }
                        return data.event || null;
                    })
                : fetch(`${API_BASE_URL}/events`)
                    .then(async (response) => {
                        const data = await response.json().catch(() => ({}));
                        if (!response.ok || !data.success) {
                            throw new Error(
                                data.message || 'Failed to load competitions.'
                            );
                        }
                        return (data.events || []).filter(
                            (event) =>
                                event.format === 'Competition' &&
                                event.state === 'Open' &&
                                !event.isCancelled &&
                                event.isRegistrable !== false
                        );
                    });

            const [teamsResponse, eventData] = await Promise.all([
                teamsRequest,
                eventRequest
            ]);

            if (teamsResponse && teamsResponse.success === false) {
                throw new Error(
                    teamsResponse.message || 'Failed to load your teams.'
                );
            }

            setTeams(teamsResponse.teams || []);

            if (contextEventId) {
                setContextEvent(eventData);
                setEvents(eventData ? [eventData] : []);
            } else {
                setContextEvent(null);
                setEvents(eventData || []);
            }
        } catch (error) {
            setLoadError(
                extractServerMessage(
                    error,
                    'Unable to load your teams and competitions.'
                )
            );
        } finally {
            setIsLoading(false);
        }
    }, [contextEventId]);

    useEffect(() => {
        if (isAuthenticated && role === 'Participant') {
            fetchPageData();
        } else {
            setIsLoading(false);
        }
    }, [fetchPageData, isAuthenticated, role]);

    const teamEventId = (team) => idOf(team.event);
    const contextTeams = contextEventId
        ? teams.filter((team) => teamEventId(team) === contextEventId)
        : teams;
    const existingContextTeam = contextEventId ? contextTeams[0] : null;

    const contextUnavailableReason = (() => {
        if (!contextEventId || !contextEvent) return '';
        if (contextEvent.format !== 'Competition') {
            return 'Teams can only be created for competitions.';
        }
        if (contextEvent.isCancelled) {
            return 'This competition has been cancelled, so a new team cannot be created.';
        }
        if (contextEvent.state !== 'Open' || contextEvent.isRegistrable === false) {
            return `Registration is currently ${contextEvent.state || 'not open'}, so a new team cannot be created for this competition yet.`;
        }
        return '';
    })();

    const onSubmit = async (formData) => {
        try {
            setIsSubmitting(true);
            setMessage('');
            setMessageType('');

            const response = await createTeam({
                eventId: contextEventId || formData.eventId,
                teamName: formData.teamName.trim()
            });

            if (!response.success) {
                setMessage(formatRegistrationError(
                    response,
                    'Failed to create team.'
                ));
                setMessageType('error');
                return;
            }

            setMessage(
                `${response.message || 'Team created successfully.'} ` +
                'You are the captain and first member. Your team is a ' +
                'draft — invite members, wait for them to accept, then ' +
                'submit the team entry.'
            );
            setMessageType('success');
            reset({
                eventId: contextEventId || formData.eventId,
                teamName: ''
            });
            await fetchPageData();
        } catch (error) {
            setMessage(formatRegistrationError(
                error,
                'Unable to create team. Please try again.'
            ));
            setMessageType('error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const renderTeam = (team) => {
        const captainId = idOf(team.captain);
        const isCaptain = captainId === currentUserId;
        const eventId = teamEventId(team);
        const members = team.members || [];

        return (
            <article className="create-team-existing" key={team._id}>
                <div>
                    <h3>{team.teamName}</h3>
                    <p>
                        <strong>Competition:</strong>{' '}
                        {team.event?.code || 'Competition'}
                        {team.event?.title ? ` - ${team.event.title}` : ''}
                    </p>
                    <p>
                        <strong>Captain:</strong>{' '}
                        {team.captain?.name || (isCaptain ? 'You' : 'Team captain')}
                        {isCaptain ? ' (you)' : ''}
                    </p>
                    <p>
                        <strong>Accepted members:</strong> {members.length} / 4
                        {members.length > 0 && (
                            <> — {members
                                .map((member) => member.participant?.name || 'Team member')
                                .join(', ')}</>
                        )}
                    </p>
                    <p>
                        <strong>Status:</strong> {team.status}
                    </p>
                </div>

                <div className="create-team-actions">
                    {team.status === 'Draft' && isCaptain && (
                        <>
                            <Link
                                to={`/participant/invite-team-member?eventId=${eventId}&teamId=${team._id}`}
                            >
                                Invite Members
                            </Link>
                            <Link
                                to={`/participant/submit-team-entry?eventId=${eventId}`}
                            >
                                Submit Team Entry
                            </Link>
                        </>
                    )}
                    {team.status === 'Draft' && !isCaptain && (
                        <Link to="/participant/invitations">
                            My Invitations
                        </Link>
                    )}
                    {team.status !== 'Draft' && (
                        <Link to="/participant/schedule">
                            View My Schedule
                        </Link>
                    )}
                </div>
            </article>
        );
    };

    if (!isAuthenticated || role !== 'Participant') {
        return (
            <>
                <Navbar />
                <main className="create-team-page">
                    <section className="create-team-card">
                        <h1>Participant Access Required</h1>
                        <p>
                            Please log in with a participant account to
                            create a competition team.
                        </p>
                    </section>
                </main>
                <Footer />
            </>
        );
    }

    const showCreateForm = !existingContextTeam;

    return (
        <>
            <Navbar />

            <main className="create-team-page">
                <section className="create-team-card">
                    <div className="create-team-header">
                        <span>COMPETITION REGISTRATION</span>
                        <h1>
                            {existingContextTeam
                                ? 'Your Team'
                                : contextEvent
                                    ? 'Create Your Team'
                                    : 'Your Teams'}
                        </h1>
                        <p>
                            {contextEvent
                                ? 'This team is for the competition you selected. Whoever creates it automatically becomes its captain and first member.'
                                : 'Your existing teams are shown first. A new team is created for one competition entry, and whoever creates it becomes its captain and first member.'}
                        </p>
                    </div>

                    {message && (
                        <div className={`create-team-message ${messageType}`}>
                            {message}
                        </div>
                    )}

                    {loadError && (
                        <div className="create-team-message error" role="alert">
                            {loadError}{' '}
                            <button
                                type="button"
                                className="create-team-retry"
                                onClick={fetchPageData}
                                disabled={isLoading}
                            >
                                Retry
                            </button>
                        </div>
                    )}

                    {isLoading ? (
                        <p className="create-team-loading">
                            Loading your teams...
                        </p>
                    ) : (
                        <>
                            {contextEvent && (
                                <div className="create-team-context">
                                    <span>Selected competition</span>
                                    <strong>
                                        {contextEvent.code} - {contextEvent.title}
                                    </strong>
                                    <small>
                                        {contextEvent.state || 'Registration state unavailable'}
                                        {contextEvent.isCancelled ? ' · Cancelled' : ''}
                                    </small>
                                </div>
                            )}

                            {contextTeams.length > 0 && (
                                <div className="create-team-existing-list">
                                    <h2>
                                        {contextEventId
                                            ? 'You already have a team for this competition'
                                            : 'Your existing teams'}
                                    </h2>
                                    {contextTeams.map(renderTeam)}
                                </div>
                            )}

                            {contextEventId && !contextEvent && !loadError && (
                                <div className="create-team-message error">
                                    This competition could not be found.
                                </div>
                            )}

                            {showCreateForm && (
                                <form onSubmit={handleSubmit(onSubmit)}>
                                    {!contextEventId && (
                                        <div className="create-team-form-group">
                                            <label htmlFor="eventId">
                                                Competition for the new team
                                            </label>
                                            <select
                                                id="eventId"
                                                {...register('eventId')}
                                            >
                                                <option value="">
                                                    Choose an open competition
                                                </option>
                                                {events.map((event) => (
                                                    <option
                                                        key={event._id}
                                                        value={event._id}
                                                    >
                                                        {event.code} - {event.title}
                                                    </option>
                                                ))}
                                            </select>
                                            {errors.eventId && (
                                                <p className="create-team-error">
                                                    {errors.eventId.message}
                                                </p>
                                            )}
                                            {events.length === 0 && (
                                                <p className="create-team-hint">
                                                    No open competitions are currently available.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    {contextUnavailableReason && (
                                        <div className="create-team-message error" role="alert">
                                            {contextUnavailableReason}
                                        </div>
                                    )}

                                    <div className="create-team-form-group">
                                        <label htmlFor="teamName">
                                            Team Name
                                        </label>
                                        <input
                                            id="teamName"
                                            type="text"
                                            placeholder="Enter your team name"
                                            maxLength={40}
                                            disabled={Boolean(contextUnavailableReason)}
                                            {...register('teamName')}
                                        />
                                        {errors.teamName && (
                                            <p className="create-team-error">
                                                {errors.teamName.message}
                                            </p>
                                        )}
                                        <p className="create-team-hint">
                                            Team name must contain 3 to 40 characters.
                                        </p>
                                    </div>

                                    <div className="create-team-note">
                                        <strong>Important:</strong>
                                        <p>
                                            You will become the team captain
                                            and first member. Invite other
                                            registered participants after
                                            creating the team; a submitted
                                            roster needs 2 to 4 accepted
                                            members including you.
                                        </p>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={
                                            isSubmitting ||
                                            Boolean(contextUnavailableReason) ||
                                            (!contextEventId && events.length === 0)
                                        }
                                    >
                                        {isSubmitting
                                            ? 'Creating Team...'
                                            : 'Create Team'}
                                    </button>
                                </form>
                            )}
                        </>
                    )}
                </section>
            </main>

            <Footer />
        </>
    );
}

export default CreateTeam;
