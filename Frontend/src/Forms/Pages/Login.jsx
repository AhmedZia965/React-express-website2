
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';
import { loginUser } from '../../Services/ParticipantApi/participantService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Login.css';

// LOGIN VALIDATION SCHEMA

const loginSchema = z.object({
    email: z
        .string()
        .trim()
        .min(1, 'Email is required.')
        .max(254, 'Email cannot exceed 254 characters.')
        .email('Enter a valid email address.')
        .toLowerCase(),

    password: z
        .string()
        .min(1, 'Password is required.')
        .min(8, 'Password must contain at least 8 characters.')
        .max(128, 'Password cannot exceed 128 characters.'),
});

function Login() {
    const navigate = useNavigate();
    const { login } = useAuth();

    const [serverError, setServerError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const {
        register,
        handleSubmit,
        formState: { errors },
    } = useForm({
        resolver: zodResolver(loginSchema),
        mode: 'onBlur',
    });

    const onSubmit = async (data) => {
        setServerError('');
        setIsSubmitting(true);

        try {
            const response = await loginUser(data);

            if (!response.success || !response.token || !response.user) {
                setServerError(
                    response.message || 'Login failed. Please try again.'
                );
                return;
            }

            // SAVE AUTHENTICATION TOKEN

            localStorage.setItem('token', response.token);

            // SAVE USER INFORMATION IN AUTH CONTEXT

            login(response.user);

            // REDIRECT ACCORDING TO USER ROLE

            switch (response.user.role) {
                case 'Admin':
                    navigate('/admin', { replace: true });
                    break;

                case 'Organizer':
                    navigate('/organizer', { replace: true });
                    break;

                case 'Participant':
                    navigate('/participant', { replace: true });
                    break;

                case 'Judge':
                    navigate('/judge', { replace: true });
                    break;

                default:
                    localStorage.removeItem('token');
                    setServerError('Invalid user role.');
                    break;
            }

        } catch (error) {
            setServerError(
                error.response?.data?.message ||
                'Unable to sign in. Please check your credentials and try again.'
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <>
            <Navbar />

            <main className="login-page">
                <div className="login-container">

                    <div className="login-heading">
                        <span>WELCOME BACK</span>
                        <h1>Sign In to TECHFEST</h1>
                        <p>
                            Access your account and continue your
                            festival journey.
                        </p>
                    </div>

                    <form
                        className="login-form"
                        onSubmit={handleSubmit(onSubmit)}
                        noValidate
                    >
                        <div className="login-form-group">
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
                                <p className="login-error">
                                    {errors.email.message}
                                </p>
                            )}
                        </div>

                        <div className="login-form-group">
                            <label htmlFor="password">Password</label>

                            <input
                                id="password"
                                type="password"
                                placeholder="Enter your password"
                                autoComplete="current-password"
                                {...register('password')}
                                aria-invalid={!!errors.password}
                            />

                            {errors.password && (
                                <p className="login-error">
                                    {errors.password.message}
                                </p>
                            )}
                        </div>

                        {serverError && (
                            <div className="login-server-error">
                                {serverError}
                            </div>
                        )}

                        <button
                            type="submit"
                            className="login-submit-btn"
                            disabled={isSubmitting}
                        >
                            {isSubmitting ? 'Signing In...' : 'Sign In'}
                        </button>

                        <p className="login-register-text">
                            Don't have an account?{' '}
                            <Link to="/register">Register</Link>
                        </p>
                    </form>

                </div>
            </main>

            <Footer />
        </>
    );
}

export default Login;
