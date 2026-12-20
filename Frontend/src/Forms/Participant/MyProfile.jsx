
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';
import {
    getParticipantProfile,
    updateParticipantProfile,
    getMyRegistrations
} from '../../Services/ParticipantApi/participantService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './MyProfile.css';

const profileSchema = z.object({
    name: z.string()
        .trim()
        .min(3, 'Name must contain at least 3 characters.')
        .max(50, 'Name cannot exceed 50 characters.'),

    university: z.string()
        .trim()
        .min(2, 'University name is required.')
        .max(100, 'University name cannot exceed 100 characters.')
});

function formatDate(date) {
    if (!date) return 'Not available';

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
        return 'Not available';
    }

    return parsedDate.toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function getStatusClass(status) {
    return String(status || 'Unknown').toLowerCase();
}

function MyProfile() {
    const { user, updateUser } = useAuth();

    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [profileError, setProfileError] = useState('');
    const [profileSuccess, setProfileSuccess] = useState('');

    const [registrations, setRegistrations] = useState([]);
    const [allowance, setAllowance] = useState({
        maximum: 5,
        confirmed: 0,
        remaining: 5
    });
    const [registrationsLoading, setRegistrationsLoading] = useState(true);
    const [registrationsError, setRegistrationsError] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(profileSchema),
        defaultValues: {
            name: '',
            university: ''
        }
    });

    useEffect(() => {
        const fetchProfile = async () => {
            try {
                setIsLoading(true);
                setProfileError('');

                const response = await getParticipantProfile();

                if (!response.success) {
                    throw new Error(response.message || 'Failed to load profile.');
                }

                const profile = response.user || response.profile;

                if (!profile) {
                    throw new Error('Profile information was not returned.');
                }

                reset({
                    name: profile.name || '',
                    university: profile.university || ''
                });

                // updateUser merges into the previous user itself.
                // Spreading the stale `user` snapshot here (and the old
                // unstable updateUser identity) re-triggered this effect
                // forever, so the form stayed on "Loading profile...".
                if (updateUser) {
                    updateUser(profile);
                }
            } catch (error) {
                setProfileError(
                    error.response?.data?.message ||
                    error.message ||
                    'Failed to load your profile.'
                );
            } finally {
                setIsLoading(false);
            }
        };

        fetchProfile();
    }, [reset, updateUser]);

    useEffect(() => {
        const fetchRegistrations = async () => {
            try {
                setRegistrationsLoading(true);
                setRegistrationsError('');

                const response = await getMyRegistrations();

                if (!response.success) {
                    throw new Error(
                        response.message || 'Failed to load registrations.'
                    );
                }

                setRegistrations(response.registrations || []);

                setAllowance(response.allowance || {
                    maximum: 5,
                    confirmed: 0,
                    remaining: 5
                });
            } catch (error) {
                setRegistrationsError(
                    error.response?.data?.message ||
                    error.message ||
                    'Failed to load your registrations.'
                );
            } finally {
                setRegistrationsLoading(false);
            }
        };

        fetchRegistrations();
    }, []);

    const onSubmit = async (formData) => {
        try {
            setIsSaving(true);
            setProfileError('');
            setProfileSuccess('');

            const response = await updateParticipantProfile(formData);

            if (!response.success) {
                throw new Error(response.message || 'Failed to update profile.');
            }

            const updatedProfile = response.user || response.profile || formData;

            reset({
                name: updatedProfile.name || formData.name,
                university: updatedProfile.university || formData.university
            });

            if (updateUser) {
                updateUser(updatedProfile);
            }

            setProfileSuccess('Your profile has been updated successfully.');
        } catch (error) {
            setProfileError(
                error.response?.data?.message ||
                error.message ||
                'Failed to update your profile.'
            );
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="my-profile-page">
                <div className="my-profile-container">

                    <div className="my-profile-heading">
                        <div>
                            <h1>My Profile</h1>
                            <p>View and manage your participant information.</p>
                        </div>

                        <Link to="/participant/dashboard" className="profile-back-button">
                            Back to Dashboard
                        </Link>
                    </div>

                    <section className="profile-card">
                        <h2>Personal Information</h2>
                        <p className="profile-section-description">
                            Update your name and university information.
                        </p>

                        {isLoading ? (
                            <p className="profile-message">Loading profile...</p>
                        ) : (
                            <form onSubmit={handleSubmit(onSubmit)}>
                                <div className="profile-form-group">
                                    <label htmlFor="name">Full Name</label>
                                    <input
                                        id="name"
                                        type="text"
                                        placeholder="Enter your full name"
                                        {...register('name')}
                                    />
                                    {errors.name && (
                                        <span className="profile-error">
                                            {errors.name.message}
                                        </span>
                                    )}
                                </div>

                                <div className="profile-form-group">
                                    <label htmlFor="university">University</label>
                                    <input
                                        id="university"
                                        type="text"
                                        placeholder="Enter your university"
                                        {...register('university')}
                                    />
                                    {errors.university && (
                                        <span className="profile-error">
                                            {errors.university.message}
                                        </span>
                                    )}
                                </div>

                                <div className="profile-form-group">
                                    <label htmlFor="email">Email Address</label>
                                    <input
                                        id="email"
                                        type="email"
                                        value={user?.email || ''}
                                        readOnly
                                    />
                                    <small>Email address cannot be changed here.</small>
                                </div>

                                <div className="profile-form-group">
                                    <label htmlFor="division">Division</label>
                                    <input
                                        id="division"
                                        type="text"
                                        value={user?.division || 'Not available'}
                                        readOnly
                                    />
                                </div>

                                {profileError && (
                                    <p className="profile-error-message">
                                        {profileError}
                                    </p>
                                )}

                                {profileSuccess && (
                                    <p className="profile-success-message">
                                        {profileSuccess}
                                    </p>
                                )}

                                <button
                                    type="submit"
                                    className="profile-save-button"
                                    disabled={isSaving}
                                >
                                    {isSaving ? 'Saving...' : 'Save Changes'}
                                </button>
                            </form>
                        )}
                    </section>

                    <section className="my-registrations-section">
                        <div className="registrations-heading">
                            <div>
                                <h2>My Registered Events</h2>
                                <p className="profile-section-description">
                                    View your event registration history and current statuses.
                                </p>
                            </div>
                        </div>

                        <div className="allowance-card">
                            <div>
                                <span className="allowance-label">Confirmed Entries</span>
                                <strong>
                                    {allowance.confirmed} / {allowance.maximum}
                                </strong>
                            </div>

                            <div>
                                <span className="allowance-label">Remaining Allowance</span>
                                <strong>{allowance.remaining}</strong>
                            </div>
                        </div>

                        {registrationsLoading ? (
                            <p className="profile-message">Loading your registrations...</p>
                        ) : registrationsError ? (
                            <p className="profile-error-message">
                                {registrationsError}
                            </p>
                        ) : registrations.length === 0 ? (
                            <div className="empty-registrations">
                                <h3>No registrations yet</h3>
                                <p>You have not registered for any events yet.</p>
                                <Link to="/events">Explore Events</Link>
                            </div>
                        ) : (
                            <div className="registrations-grid">
                                {registrations.map((registration) => {
                                    const event = registration.event;

                                    if (!event) return null;

                                    return (
                                        <article
                                            className="registration-card"
                                            key={registration._id}
                                        >
                                            <div className="registration-card-top">
                                                <span className="registration-event-code">
                                                    {event.code}
                                                </span>

                                                <span
                                                    className={`registration-status ${getStatusClass(registration.status)}`}
                                                >
                                                    {registration.status}
                                                </span>
                                            </div>

                                            <h3>{event.title}</h3>

                                            <p className="registration-description">
                                                {event.description || 'No description available.'}
                                            </p>

                                            <div className="registration-details">
                                                <p>
                                                    <strong>Event Type:</strong> {event.format}
                                                </p>

                                                <p>
                                                    <strong>Entry Type:</strong> {registration.entryType}
                                                </p>

                                                <p>
                                                    <strong>Registration Date:</strong>{' '}
                                                    {formatDate(
                                                        registration.submittedAt ||
                                                        registration.registrationDate
                                                    )}
                                                </p>

                                                {registration.confirmedAt && (
                                                    <p>
                                                        <strong>Confirmation Date:</strong>{' '}
                                                        {formatDate(registration.confirmedAt)}
                                                    </p>
                                                )}

                                                <p>
                                                    <strong>Fee:</strong>{' '}
                                                    {event.fee === 0 ? 'Free' : `${event.fee} PKR`}
                                                </p>

                                                <p>
                                                    <strong>Registration:</strong>{' '}
                                                    {event.isPublished ? 'Published' : 'Unpublished'}
                                                </p>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </div>
            </main>

            <Footer />
        </>
    );
}

export default MyProfile;
