
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';
import {
    getParticipantProfile,
    updateParticipantProfile
} from '../../Services/ParticipantApi/participantService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './MyProfile.css';

// PROFILE VALIDATION SCHEMA

const profileSchema = z.object({
    name: z
        .string()
        .trim()
        .min(2, 'Name must contain at least 2 characters.')
        .max(60, 'Name cannot exceed 60 characters.'),

    university: z
        .string()
        .trim()
        .min(2, 'University name must contain at least 2 characters.')
        .max(100, 'University name cannot exceed 100 characters.'),
});

function MyProfile() {
    const { user, updateUser } = useAuth();

    const [serverError, setServerError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isLoading, setIsLoading] = useState(true);

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isDirty },
    } = useForm({
        resolver: zodResolver(profileSchema),
        mode: 'onBlur',
        defaultValues: {
            name: user?.name || '',
            university: user?.university || '',
        },
    });

    // FETCH LATEST PROFILE

    useEffect(() => {
        const fetchProfile = async () => {
            try {
                setIsLoading(true);
                setServerError('');

                const response = await getParticipantProfile();

                if (response.success) {
                    const profile = response.user;

                    updateUser(profile);

                    reset({
                        name: profile.name || '',
                        university: profile.university || '',
                    });
                }
            } catch (error) {
                setServerError(
                    error.response?.data?.message ||
                    'Unable to load profile information.'
                );
            } finally {
                setIsLoading(false);
            }
        };

        fetchProfile();
    }, [reset, updateUser]);

    // SAVE PROFILE

    const onSubmit = async (data) => {
        setServerError('');
        setSuccessMessage('');
        setIsSubmitting(true);

        try {
            const response = await updateParticipantProfile(data);

            if (response.success) {
                const profile = response.user;

                updateUser(profile);

                reset({
                    name: profile.name || data.name,
                    university: profile.university || data.university,
                });

                setSuccessMessage(
                    response.message || 'Profile updated successfully.'
                );
            }
        } catch (error) {
            setServerError(
                error.response?.data?.message ||
                'Unable to update profile. Please try again.'
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="my-profile-page">

                <div className="my-profile-container">

                    <Link
                        to="/participant"
                        className="profile-back-link"
                    >
                        ← Back to Dashboard
                    </Link>

                    <div className="my-profile-heading">
                        <span>ACCOUNT SETTINGS</span>
                        <h1>My Profile</h1>
                        <p>
                            View your account information and update
                            your personal details.
                        </p>
                    </div>

                    {isLoading ? (
                        <p>Loading profile information...</p>
                    ) : (
                        <>
                            {/* PROFILE INFORMATION */}

                            <section className="profile-information-card">

                                <div className="profile-card-heading">
                                    <div className="profile-avatar">
                                        👤
                                    </div>

                                    <div>
                                        <h2>{user?.name || 'Participant'}</h2>
                                        <p>{user?.email || 'No email available'}</p>
                                    </div>
                                </div>

                                <div className="profile-role">
                                    Participant Account
                                </div>

                            </section>

                            {/* EDIT PROFILE FORM */}

                            <section className="profile-edit-card">

                                <div className="profile-section-heading">
                                    <h2>Personal Information</h2>
                                    <p>
                                        You can update your name and university.
                                    </p>
                                </div>

                                <form
                                    className="profile-form"
                                    onSubmit={handleSubmit(onSubmit)}
                                    noValidate
                                >

                                    {/* NAME */}

                                    <div className="profile-form-group">
                                        <label htmlFor="name">
                                            Full Name
                                        </label>

                                        <input
                                            id="name"
                                            type="text"
                                            placeholder="Enter your full name"
                                            {...register('name')}
                                            aria-invalid={!!errors.name}
                                        />

                                        {errors.name && (
                                            <p className="profile-error">
                                                {errors.name.message}
                                            </p>
                                        )}
                                    </div>

                                    {/* EMAIL */}

                                    <div className="profile-form-group">
                                        <label htmlFor="email">
                                            Email Address
                                        </label>

                                        <input
                                            id="email"
                                            type="email"
                                            value={user?.email || ''}
                                            readOnly
                                            disabled
                                        />

                                        <small>
                                            Email address cannot be changed.
                                        </small>
                                    </div>

                                    {/* UNIVERSITY */}

                                    <div className="profile-form-group">
                                        <label htmlFor="university">
                                            University
                                        </label>

                                        <input
                                            id="university"
                                            type="text"
                                            placeholder="Enter your university"
                                            {...register('university')}
                                            aria-invalid={!!errors.university}
                                        />

                                        {errors.university && (
                                            <p className="profile-error">
                                                {errors.university.message}
                                            </p>
                                        )}
                                    </div>

                                    {/* DIVISION */}

                                    <div className="profile-form-group">
                                        <label htmlFor="division">
                                            Division
                                        </label>

                                        <input
                                            id="division"
                                            type="text"
                                            value={user?.division || 'Not available'}
                                            readOnly
                                            disabled
                                        />

                                        <small>
                                            Division cannot be changed.
                                        </small>
                                    </div>

                                    {/* SERVER ERROR */}

                                    {serverError && (
                                        <div className="profile-server-error">
                                            {serverError}
                                        </div>
                                    )}

                                    {/* SUCCESS MESSAGE */}

                                    {successMessage && (
                                        <div className="profile-success">
                                            {successMessage}
                                        </div>
                                    )}

                                    {/* ACTIONS */}

                                    <div className="profile-form-actions">

                                        <button
                                            type="button"
                                            className="profile-cancel-btn"
                                            onClick={() => {
                                                reset({
                                                    name: user?.name || '',
                                                    university: user?.university || '',
                                                });

                                                setServerError('');
                                                setSuccessMessage('');
                                            }}
                                        >
                                            Cancel
                                        </button>

                                        <button
                                            type="submit"
                                            className="profile-save-btn"
                                            disabled={!isDirty || isSubmitting}
                                        >
                                            {isSubmitting ? 'Saving...' : 'Save'}
                                        </button>

                                    </div>

                                </form>

                            </section>
                        </>
                    )}

                </div>

            </main>

            <Footer />
        </>
    );
}

export default MyProfile;
