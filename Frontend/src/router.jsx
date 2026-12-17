
import { createBrowserRouter } from 'react-router-dom';

import Home from './Forms/Pages/Home';
import Events from './Forms/Pages/Events';
import EventDetails from './Forms/Pages/EventDetails';
import Login from './Forms/Pages/Login';
import Register from './Forms/Pages/Register';

import AdminDashboard from './Forms/Admin/AdminDashboard';
import Users from './Forms/Admin/Users';

import OrganizerDashboard from './Forms/Organizer/OrganizerDashboard';
import ManageEvents from './Forms/Organizer/ManageEvents';

import ParticipantDashboard from './Forms/Participant/ParticipantDashboard';
import MyProfile from './Forms/Participant/MyProfile';

import JudgeDashboard from './Forms/Judge/JudgeDashboard';

import ProtectedRoute from './ProtectedRoutes/ProtectedRoute';

const router = createBrowserRouter([

    // Public Pages
    {
        path: '/',
        element: <Home />,
    },
    {
        path: '/events',
        element: <Events />,
    },
    {
        path: '/events/:id',
        element: <EventDetails />,
    },
    {
        path: '/login',
        element: <Login />,
    },
    {
        path: '/register',
        element: <Register />,
    },

    // Admin Pages
    {
        element: <ProtectedRoute allowedRoles={['Admin']} />,
        children: [
            {
                path: '/admin',
                element: <AdminDashboard />,
            },
            {
                path: '/admin/users',
                element: <Users />,
            },
        ],
    },

    // Organizer Pages
    {
        element: <ProtectedRoute allowedRoles={['Organizer']} />,
        children: [
            {
                path: '/organizer',
                element: <OrganizerDashboard />,
            },
            {
                path: '/organizer/events',
                element: <ManageEvents />,
            },
        ],
    },

    // Participant Pages
    {
        element: <ProtectedRoute allowedRoles={['Participant']} />,
        children: [
            {
                path: '/participant',
                element: <ParticipantDashboard />,
            },
            {
                path: '/participant/profile',
                element: <MyProfile />,
            },
        ],
    },

    // Judge Page
    {
        element: <ProtectedRoute allowedRoles={['Judge']} />,
        children: [
            {
                path: '/judge',
                element: <JudgeDashboard />,
            },
        ],
    },

]);

export default router;
