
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
    const [allUsers, setAllUsers] = useState([]);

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

    // Fetch users with search and role filtering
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

    // Fetch all users for overall statistics
    const fetchAllUsers = useCallback(async () => {
        try {
            const response = await getUsers();
            setAllUsers(response.users || []);
        } catch (error) {
            console.error('Failed to load user statistics:', error);
        }
    }, []);

    useEffect(() => {
        const delaySearch = setTimeout(() => {
            fetchUsers();
        }, 300);

        return () => clearTimeout(delaySearch);
    }, [fetchUsers]);

    // Fetch overall user statistics
    useEffect(() => {
        fetchAllUsers();
    }, [fetchAllUsers]);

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

            await Promise.all([
                fetchUsers(),
                fetchAllUsers()
            ]);

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Failed to create user account.'
            );

            setMessageType('error');
        }
    };

    // User statistics from all registered accounts
    const organizerCount = allUsers.filter(
        user => user.role === 'Organizer'
    ).length;

    const participantCount = allUsers.filter(
        user => user.role === 'Participant'
    ).length;

    const judgeCount = allUsers.filter(
        user => user.role === 'Judge'
    ).length;

    const adminCount = allUsers.filter(
        user => user.role === 'Admin'
    ).length;

    return (
        <>
            <Navbar />

            <main className="admin-users-page">

                {/* HEADER */}

                <section className="admin-users-header">
                    <div>
                        <span className="admin-users-label">
                            ADMINISTRATION PORTAL
                        </span>

                        <h1>Manage Users</h1>

                        <p>
                            Manage participant, organizer, judge and
                            administrator accounts.
                        </p>
                    </div>

                    <button
                        type="button"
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

                {/* USER STATISTICS */}

                <section className="users-statistics">

                    <div className="users-stat-card">
                        <span className="users-stat-icon">👥</span>
                        <div>
                            <p>Total Users</p>
                            <h2>{allUsers.length}</h2>
                        </div>
                    </div>

                    <div className="users-stat-card">
                        <span className="users-stat-icon organizer-icon">🛠️</span>
                        <div>
                            <p>Organizers</p>
                            <h2>{organizerCount}</h2>
                        </div>
                    </div>

                    <div className="users-stat-card">
                        <span className="users-stat-icon participant-icon">🎓</span>
                        <div>
                            <p>Participants</p>
                            <h2>{participantCount}</h2>
                        </div>
                    </div>

                    <div className="users-stat-card">
                        <span className="users-stat-icon judge-icon">⚖️</span>
                        <div>
                            <p>Judges</p>
                            <h2>{judgeCount}</h2>
                        </div>
                    </div>

                    <div className="users-stat-card">
                        <span className="users-stat-icon admin-icon">🔐</span>
                        <div>
                            <p>Admins</p>
                            <h2>{adminCount}</h2>
                        </div>
                    </div>

                </section>

                {/* CREATE USER FORM */}

                {showForm && (
                    <section className="create-user-section">

                        <div className="users-section-heading">
                            <div>
                                <h2>Create New User</h2>
                                <p>
                                    Add a new Organizer or Judge account.
                                </p>
                            </div>
                        </div>

                        <form onSubmit={handleSubmit(onSubmit)}>

                            <div className="user-form-grid">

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
                                        lowercase, a number and a special character.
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

                {/* USERS TABLE */}

                <section className="users-list-section">

                    <div className="users-section-heading">
                        <div>
                            <h2>All User Accounts</h2>
                            <p>
                                Search, filter and view registered accounts.
                            </p>
                        </div>

                        <span className="users-total-badge">
                            {users.length} Users
                        </span>
                    </div>

                    {/* SEARCH AND FILTER */}

                    <div className="users-filters">

                        <div className="users-search-box">
                            <span>⌕</span>

                            <input
                                type="search"
                                placeholder="Search by name or email..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                            />
                        </div>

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

                    {/* TABLE */}

                    <div className="users-table-container">

                        {isLoading ? (
                            <div className="users-table-message">
                                Loading user accounts...
                            </div>
                        ) : listError ? (
                            <div className="users-table-message users-table-error">
                                {listError}
                            </div>
                        ) : users.length === 0 ? (
                            <div className="users-table-message">
                                <div className="users-empty-icon">👥</div>
                                <h3>No Users Found</h3>
                                <p>
                                    No accounts match your current search
                                    or role filter.
                                </p>
                            </div>
                        ) : (
                            <div className="users-table-scroll">

                                <table className="users-table">

                                    <thead>
                                        <tr>
                                            <th>#</th>
                                            <th>User</th>
                                            <th>Email Address</th>
                                            <th>Role</th>
                                            <th>Account Created</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {users.map((user, index) => (
                                            <tr key={user._id}>
                                                <td>{index + 1}</td>

                                                <td>
                                                    <div className="table-user-info">
                                                        <div className="table-user-avatar">
                                                            {user.name?.charAt(0).toUpperCase()}
                                                        </div>

                                                        <strong>{user.name}</strong>
                                                    </div>
                                                </td>

                                                <td>{user.email}</td>

                                                <td>
                                                    <span className={`table-role-badge ${user.role?.toLowerCase()}`}>
                                                        {user.role}
                                                    </span>
                                                </td>

                                                <td>
                                                    {user.createdAt
                                                        ? new Date(user.createdAt)
                                                            .toLocaleDateString('en-PK', {
                                                                timeZone: 'Asia/Karachi',
                                                                day: '2-digit',
                                                                month: 'short',
                                                                year: 'numeric'
                                                            })
                                                        : '—'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>

                                </table>

                            </div>
                        )}

                    </div>

                    {!isLoading && !listError && users.length > 0 && (
                        <div className="users-table-footer">
                            Showing {users.length} user account(s)
                        </div>
                    )}

                </section>

            </main>

            <Footer />
        </>
    );
}

export default Users;
