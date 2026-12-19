
import { useState, useEffect, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';
import {
    createTeam,
    getMyTeams,
    formatRegistrationError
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

function CreateTeam() {

    const { isAuthenticated, role } = useAuth();

    const [events, setEvents] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(teamSchema),
        defaultValues: {
            eventId: '',
            teamName: ''
        }
    });

    // Fetch available competitions
    const fetchCompetitions = useCallback(async () => {
        try {
            setIsLoading(true);
            setMessage('');

            const response = await fetch(
                `${API_BASE_URL}/events`
            );

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message || 'Failed to load competitions.'
                );
            }

            setEvents(
                (data.events || []).filter(
                    event =>
                        event.format === 'Competition' &&
                        event.state === 'Open' &&
                        !event.isCancelled &&
                        event.isRegistrable !== false
                )
            );

        } catch (error) {
            setMessage(
                error.message || 'Unable to load competitions.'
            );
            setMessageType('error');

        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchCompetitions();
    }, [fetchCompetitions]);

    // Create Team
    const onSubmit = async (formData) => {

        try {
            setIsSubmitting(true);
            setMessage('');
            setMessageType('');

            const response = await createTeam({
                eventId: formData.eventId,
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
                'Your team is a draft — it is not confirmed or on a ' +
                'waiting list until you submit the team entry.'
            );
            setMessageType('success');

            reset();

            await fetchMyTeams();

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

    // Refresh participant teams after creation
    const fetchMyTeams = async () => {
        try {
            await getMyTeams();
        } catch (error) {
            console.error('Unable to refresh teams:', error);
        }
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

    return (
        <>
            <Navbar />

            <main className="create-team-page">

                <section className="create-team-card">

                    <div className="create-team-header">
                        <span>COMPETITION REGISTRATION</span>
                        <h1>Create Your Team</h1>

                        <p>
                            Create a team for a competition. You will
                            automatically become its captain and first member.
                        </p>
                    </div>

                    {message && (
                        <div className={`create-team-message ${messageType}`}>
                            {message}
                        </div>
                    )}

                    <form onSubmit={handleSubmit(onSubmit)}>

                        <div className="create-team-form-group">

                            <label htmlFor="eventId">
                                Select Competition
                            </label>

                            {isLoading ? (
                                <p className="create-team-loading">
                                    Loading competitions...
                                </p>
                            ) : (
                                <select
                                    id="eventId"
                                    {...register('eventId')}
                                >
                                    <option value="">
                                        Choose a competition
                                    </option>

                                    {events.map(event => (
                                        <option
                                            key={event._id}
                                            value={event._id}
                                        >
                                            {event.code} - {event.title}
                                        </option>
                                    ))}
                                </select>
                            )}

                            {errors.eventId && (
                                <p className="create-team-error">
                                    {errors.eventId.message}
                                </p>
                            )}

                            {!isLoading && events.length === 0 && (
                                <p className="create-team-hint">
                                    No open competitions are currently available.
                                </p>
                            )}

                        </div>

                        <div className="create-team-form-group">

                            <label htmlFor="teamName">
                                Team Name
                            </label>

                            <input
                                id="teamName"
                                type="text"
                                placeholder="Enter your team name"
                                maxLength={40}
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
                                You will become the team captain. You can
                                invite other registered participants after
                                creating your team.
                            </p>
                        </div>

                        <button
                            type="submit"
                            disabled={
                                isSubmitting ||
                                isLoading ||
                                events.length === 0
                            }
                        >
                            {isSubmitting
                                ? 'Creating Team...'
                                : 'Create Team'}
                        </button>

                    </form>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default CreateTeam;
