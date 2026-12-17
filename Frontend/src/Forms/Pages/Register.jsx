
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';
import { registerParticipant } from '../../Services/ParticipantApi/participantService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Register.css';

// REGISTRATION VALIDATION SCHEMA

const registerSchema = z.object({
    name: z
        .string()
        .trim()
        .min(2, 'Name must contain at least 2 characters.')
        .max(60, 'Name cannot exceed 60 characters.')
        .regex(
            /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u,
            'Name can contain letters, spaces, apostrophes and hyphens only.'
        ),

    email: z
        .string()
        .trim()
        .min(1, 'Email is required.')
        .max(254, 'Email cannot exceed 254 characters.')
        .email('Enter a valid email address.')
        .toLowerCase(),

    password: z
        .string()
        .min(8, 'Password must contain at least 8 characters.')
        .max(128, 'Password cannot exceed 128 characters.')
        .regex(/[A-Z]/, 'Password must contain an uppercase letter.')
        .regex(/[a-z]/, 'Password must contain a lowercase letter.')
        .regex(/[0-9]/, 'Password must contain a number.')
        .regex(
            /[^A-Za-z0-9]/,
            'Password must contain a special character.'
        )
        .refine(
            value => !/\s/.test(value),
            'Password cannot contain spaces.'
        ),

    university: z
        .string()
        .trim()
        .min(2, 'University name must contain at least 2 characters.')
        .max(100, 'University name cannot exceed 100 characters.'),

    division: z
        .enum(['A', 'B', 'C'], {
            error: 'Please select a valid division.',
        }),
});

function Register() {
    const navigate = useNavigate();
    const { login } = useAuth();

    const [serverError, setServerError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const {
        register,
        handleSubmit,
        formState: { errors },
    } = useForm({
        resolver: zodResolver(registerSchema),
        mode: 'onBlur',
    });

    const onSubmit = async (data) => {
        setServerError('');
        setIsSubmitting(true);

        try {
            const response = await registerParticipant(data);

            if (!response.success || !response.token || !response.user) {
                setServerError(
                    response.message || 'Registration failed. Please try again.'
                );
                return;
            }

            // SAVE AUTHENTICATION TOKEN

            localStorage.setItem('token', response.token);

            // SAVE USER INFORMATION IN AUTH CONTEXT

            login(response.user);

            // REDIRECT TO PARTICIPANT DASHBOARD

            navigate('/participant', { replace: true });

        } catch (error) {
            setServerError(
                error.response?.data?.message ||
                'Registration failed. Please try again.'
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="register-page">
                <div className="register-container">

                    <div className="register-heading">
                        <span>JOIN TECHFEST</span>
                        <h1>Create Your Account</h1>
                        <p>
                            Register as a participant and become part
                            of the University Technology Festival.
                        </p>
                    </div>

                    <form
                        className="register-form"
                        onSubmit={handleSubmit(onSubmit)}
                        noValidate
                    >

                        {/* FULL NAME */}

                        <div className="register-form-group">
                            <label htmlFor="name">Full Name</label>

                            <input
                                id="name"
                                type="text"
                                placeholder="Enter your full name"
                                autoComplete="name"
                                {...register('name')}
                                aria-invalid={!!errors.name}
                            />

                            {errors.name && (
                                <p className="register-error">
                                    {errors.name.message}
                                </p>
                            )}
                        </div>

                        {/* EMAIL */}

                        <div className="register-form-group">
                            <label htmlFor="email">Email Address</label>

                            <input
                                id="email"
                                type="email"
                                placeholder="Enter your email"
                                autoComplete="email"
                                {...register('email')}
                                aria-invalid={!!errors.email}
                            />

                            {errors.email && (
                                <p className="register-error">
                                    {errors.email.message}
                                </p>
                            )}
                        </div>

                        {/* PASSWORD */}

                        <div className="register-form-group">
                            <label htmlFor="password">Password</label>

                            <input
                                id="password"
                                type="password"
                                placeholder="Create a strong password"
                                autoComplete="new-password"
                                {...register('password')}
                                aria-invalid={!!errors.password}
                            />

                            {errors.password && (
                                <p className="register-error">
                                    {errors.password.message}
                                </p>
                            )}

                            <small className="register-hint">
                                Minimum 8 characters, including uppercase,
                                lowercase, number and special character.
                                Spaces are not allowed.
                            </small>
                        </div>

                        {/* UNIVERSITY */}

                        <div className="register-form-group">
                            <label htmlFor="university">University</label>

                            <input
                                id="university"
                                type="text"
                                placeholder="Enter your university"
                                autoComplete="organization"
                                {...register('university')}
                                aria-invalid={!!errors.university}
                            />

                            {errors.university && (
                                <p className="register-error">
                                    {errors.university.message}
                                </p>
                            )}
                        </div>

                        {/* DIVISION */}

                        <div className="register-form-group">
                            <label htmlFor="division">Division</label>

                            <select
                                id="division"
                                defaultValue=""
                                {...register('division')}
                                aria-invalid={!!errors.division}
                            >
                                <option value="" disabled>
                                    Select your division
                                </option>
                                <option value="A">Division A</option>
                                <option value="B">Division B</option>
                                <option value="C">Division C</option>
                            </select>

                            {errors.division && (
                                <p className="register-error">
                                    {errors.division.message}
                                </p>
                            )}
                        </div>

                        {/* SERVER ERROR */}

                        {serverError && (
                            <div className="register-server-error">
                                {serverError}
                            </div>
                        )}

                        {/* SUBMIT */}

                        <button
                            type="submit"
                            className="register-submit-btn"
                            disabled={isSubmitting}
                        >
                            {isSubmitting
                                ? 'Creating Account...'
                                : 'Register'}
                        </button>

                        <p className="register-login-text">
                            Already have an account?{' '}
                            <Link to="/login">Sign In</Link>
                        </p>

                    </form>
                </div>
            </main>

            <Footer />
        </>
    );
}

export default Register;
