
import { useState, useEffect, useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import {
    createUser,
    getUsers,
    searchUsers,
    filterUsers
} from '../../Services/AdminApi/adminService';

import './Users.css';

const userSchema = z.object({
    name: z.string()
        .trim()
        .min(2, 'Name must contain at least 2 characters.')
        .max(60, 'Name cannot exceed 60 characters.')
        .regex(
            /^[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*$/u,
            'Name can only contain letters, spaces, hyphens, or apostrophes.'
        ),

    email: z.string()
        .trim()
        .toLowerCase()
        .min(1, 'Email is required.')
        .email('Enter a valid email address.')
        .max(254, 'Email cannot exceed 254 characters.'),

    password: z.string()
        .min(8, 'Password must contain at least 8 characters.')
        .max(128, 'Password cannot exceed 128 characters.')
        .refine(
            value => value === value.trim(),
            'Password cannot start or end with spaces.'
        )
        .regex(/[A-Z]/, 'Include at least one uppercase letter.')
        .regex(/[a-z]/, 'Include at least one lowercase letter.')
        .regex(/[0-9]/, 'Include at least one number.')
        .regex(/[^A-Za-z0-9]/, 'Include at least one special character.'),

    role: z.enum(['Organizer', 'Judge'], {
        errorMap: () => ({ message: 'Select a valid role.' })
    })
});

function Users() {
    const [showForm, setShowForm] = useState(false);
    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState('All');

    const [users, setUsers] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [listError, setListError] = useState('');
    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isSubmitting }
    } = useForm({
        resolver: zodResolver(userSchema),
        defaultValues: {
            name: '',
            email: '',
            password: '',
            role: 'Organizer'
        }
    });

    // Load, search, and filter users
    const fetchUsers = useCallback(async () => {
        setIsLoading(true);
        setListError('');

        try {
            let response;

            const searchTerm = search.trim();

            if (searchTerm) {
                response = await searchUsers(searchTerm);
            } else if (roleFilter !== 'All') {
                response = await filterUsers(roleFilter);
            } else {
                response = await getUsers();
            }

            let fetchedUsers = response.users || [];

            // Apply role filter after searching if both are selected
            if (searchTerm && roleFilter !== 'All') {
                fetchedUsers = fetchedUsers.filter(
                    user => user.role === roleFilter
                );
            }

            setUsers(fetchedUsers);

        } catch (error) {
            setUsers([]);
            setListError(
                error.response?.data?.message ||
                'Failed to load users. Please try again.'
            );
        } finally {
            setIsLoading(false);
        }
    }, [search, roleFilter]);

    useEffect(() => {
        const delaySearch = setTimeout(() => {
            fetchUsers();
        }, 300);

        return () => clearTimeout(delaySearch);
    }, [fetchUsers]);

    // Create Organizer or Judge account
    const onSubmit = async (data) => {
        setMessage('');
        setMessageType('');

        try {
            const response = await createUser(data);

            setMessage(
                response.message || 'User account created successfully.'
            );

            setMessageType('success');

            reset();

            // Refresh the users list
            await fetchUsers();

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Failed to create user account.'
            );

            setMessageType('error');
        }
    };

    return (
        <>
            <Navbar />

            <main className="admin-users-page">

                <section className="admin-users-header">
                    <div>
                        <span className="admin-users-label">
                            ADMINISTRATION
                        </span>

                        <h1>Manage Users</h1>

                        <p>
                            Create and manage Organizer and Judge accounts.
                        </p>
                    </div>

                    <button
                        className="add-user-button"
                        onClick={() => {
                            setShowForm(!showForm);
                            setMessage('');
                            setMessageType('');
                        }}
                    >
                        {showForm ? 'Close Form' : '+ Create User'}
                    </button>
                </section>

                {showForm && (
                    <section className="create-user-section">

                        <h2>Create New User</h2>

                        <form onSubmit={handleSubmit(onSubmit)}>

                            <div className="user-form-group">
                                <label htmlFor="name">Full Name</label>

                                <input
                                    id="name"
                                    type="text"
                                    placeholder="Enter full name"
                                    maxLength={60}
                                    {...register('name')}
                                />

                                {errors.name && (
                                    <span className="user-error">
                                        {errors.name.message}
                                    </span>
                                )}
                            </div>

                            <div className="user-form-group">
                                <label htmlFor="email">Email Address</label>

                                <input
                                    id="email"
                                    type="email"
                                    placeholder="Enter email address"
                                    maxLength={254}
                                    {...register('email')}
                                />

                                {errors.email && (
                                    <span className="user-error">
                                        {errors.email.message}
                                    </span>
                                )}
                            </div>

                            <div className="user-form-group">
                                <label htmlFor="password">Password</label>

                                <input
                                    id="password"
                                    type="password"
                                    placeholder="Create a strong password"
                                    maxLength={128}
                                    {...register('password')}
                                />

                                {errors.password && (
                                    <span className="user-error">
                                        {errors.password.message}
                                    </span>
                                )}

                                <small>
                                    At least 8 characters, including uppercase,
                                    lowercase, a number, and a special character.
                                </small>
                            </div>

                            <div className="user-form-group">
                                <label htmlFor="role">Account Role</label>

                                <select id="role" {...register('role')}>
                                    <option value="Organizer">Organizer</option>
                                    <option value="Judge">Judge</option>
                                </select>

                                {errors.role && (
                                    <span className="user-error">
                                        {errors.role.message}
                                    </span>
                                )}
                            </div>

                            <div className="user-form-actions">

                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                >
                                    {isSubmitting ? 'Creating...' : 'Create User'}
                                </button>

                                <button
                                    type="button"
                                    className="user-cancel-button"
                                    onClick={() => {
                                        reset();
                                        setShowForm(false);
                                        setMessage('');
                                        setMessageType('');
                                    }}
                                >
                                    Cancel
                                </button>

                            </div>

                            {message && (
                                <p className={`user-form-message ${messageType}`}>
                                    {message}
                                </p>
                            )}

                        </form>
                    </section>
                )}

                <section className="users-list-section">

                    <div className="users-list-heading">
                        <h2>All Users</h2>

                        <p>
                            Search and filter user accounts.
                        </p>
                    </div>

                    <div className="users-filters">

                        <input
                            type="search"
                            placeholder="Search by name or email..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />

                        <select
                            value={roleFilter}
                            onChange={(e) => setRoleFilter(e.target.value)}
                        >
                            <option value="All">All Roles</option>
                            <option value="Participant">Participant</option>
                            <option value="Organizer">Organizer</option>
                            <option value="Judge">Judge</option>
                            <option value="Admin">Admin</option>
                        </select>

                    </div>

                    <div className="users-results">

                        {isLoading ? (
                            <p>Loading users...</p>
                        ) : listError ? (
                            <p>{listError}</p>
                        ) : users.length === 0 ? (

                            <div className="users-empty-state">
                                <div className="users-empty-icon">👥</div>

                                <h3>No Users Available</h3>

                                <p>
                                    No user accounts match your search or filter.
                                </p>
                            </div>

                        ) : (

                            <>
                                <p className="users-count">
                                    Showing {users.length} user(s)
                                </p>

                                <div className="users-list">

                                    {users.map(user => (
                                        <div
                                            className="user-item"
                                            key={user._id}
                                        >
                                            <div>
                                                <h3>{user.name}</h3>
                                                <p>{user.email}</p>
                                            </div>

                                            <span className={`user-role ${user.role?.toLowerCase()}`}>
                                                {user.role}
                                            </span>
                                        </div>
                                    ))}

                                </div>
                            </>
                        )}

                    </div>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default Users;
