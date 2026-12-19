
import { createBrowserRouter } from 'react-router-dom';

import Home from './Forms/Pages/Home';
import Events from './Forms/Pages/Events';
import EventDetails from './Forms/Pages/EventDetails';
import Results from './Forms/Pages/Results';
import NotFound from './Forms/Pages/NotFound';
import Login from './Forms/Pages/Login';
import Register from './Forms/Pages/Register';

import AdminDashboard from './Forms/Admin/AdminDashboard';
import Users from './Forms/Admin/Users';
import Payments from './Forms/Admin/Payments';
import Refunds from './Forms/Admin/Refunds';
import Appeals from './Forms/Admin/Appeals';
import Reports from './Forms/Admin/Reports';
import Audit from './Forms/Admin/Audit';

import OrganizerDashboard from './Forms/Organizer/OrganizerDashboard';
import ManageEvents from './Forms/Organizer/ManageEvents';
import ScheduleEvent from './Forms/Organizer/ScheduleEvent';
import EventEntries from './Forms/Organizer/EventEntries';
import WaitingList from './Forms/Organizer/WaitingList';
import OrganizerWithdrawEntry from './Forms/Organizer/WithdrawEntry';
import Attendance from './Forms/Organizer/Attendance';

import ParticipantDashboard from './Forms/Participant/ParticipantDashboard';
import MyProfile from './Forms/Participant/MyProfile';
import MySchedule from './Forms/Participant/MySchedule';
import Invoices from './Forms/Participant/Invoices';
import CreateTeam from './Forms/Participant/CreateTeam';
import InviteTeamMember from './Forms/Participant/InviteTeamMember';
import InvitationResponse from './Forms/Participant/InvitationResponse';
import SubmitTeamEntry from './Forms/Participant/SubmitTeamEntry';
import TransferCaptain from './Forms/Participant/TransferCaptain';
import LeaveTeam from './Forms/Participant/LeaveTeam';
import ParticipantWithdrawEntry from './Forms/Participant/WithdrawEntry';
import Notifications from './Forms/Participant/Notifications';

import JudgeDashboard from './Forms/Judge/JudgeDashboard';
import JudgeCompetition from './Forms/Judge/JudgeCompetition';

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
        // Public published competition results; deep-linkable with
        // ?eventId=<id>&version=<n>.
        path: '/results',
        element: <Results />,
    },
    {
        // Per-competition alias; ?version=<n> selects a version.
        path: '/events/:id/results',
        element: <Results />,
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
            {
                path: '/admin/payments',
                element: <Payments />,
            },
            {
                path: '/admin/refunds',
                element: <Refunds />,
            },
            {
                path: '/admin/appeals',
                element: <Appeals />,
            },
            {
                path: '/admin/reports',
                element: <Reports />,
            },
            {
                path: '/admin/audit',
                element: <Audit />,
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
            {
                path: '/organizer/events/:eventId/schedule',
                element: <ScheduleEvent />,
            },
            {
                path: '/organizer/events/:eventId/entries',
                element: <EventEntries />,
            },
            {
                path: '/organizer/events/:eventId/waiting-list',
                element: <WaitingList />,
            },
            {
                path: '/organizer/events/:eventId/withdraw',
                element: <OrganizerWithdrawEntry />,
            },
            {
                path: '/organizer/withdraw-entry',
                element: <OrganizerWithdrawEntry />,
            },
            {
                path: '/organizer/attendance',
                element: <Attendance />,
            },
            {
                // Per-event alias (linked from Manage Events); the
                // plain /organizer/attendance route above stays valid.
                path: '/organizer/events/:eventId/attendance',
                element: <Attendance />,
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
                // Alias linked from My Profile; /participant stays canonical.
                path: '/participant/dashboard',
                element: <ParticipantDashboard />,
            },
            {
                path: '/participant/profile',
                element: <MyProfile />,
            },
            {
                path: '/participant/schedule',
                element: <MySchedule />,
            },
            {
                // Alias linked from the dashboard; registrations are
                // presented grouped on the schedule page.
                path: '/participant/registrations',
                element: <MySchedule />,
            },
            {
                path: '/participant/invoices',
                element: <Invoices />,
            },
            {
                path: '/participant/create-team',
                element: <CreateTeam />,
            },
            {
                path: '/participant/invite-team-member',
                element: <InviteTeamMember />,
            },
            {
                path: '/participant/invitations',
                element: <InvitationResponse />,
            },
            {
                path: '/participant/submit-team-entry',
                element: <SubmitTeamEntry />,
            },
            {
                path: '/participant/transfer-captain',
                element: <TransferCaptain />,
            },
            {
                path: '/participant/leave-team',
                element: <LeaveTeam />,
            },
            {
                path: '/participant/withdraw-entry',
                element: <ParticipantWithdrawEntry />,
            },
            {
                path: '/participant/notifications',
                element: <Notifications />,
            },
        ],
    },

    // Judge Pages
    {
        element: <ProtectedRoute allowedRoles={['Judge']} />,
        children: [
            {
                path: '/judge',
                element: <JudgeDashboard />,
            },
            {
                path: '/judge/competitions/:eventId',
                element: <JudgeCompetition />,
            },
        ],
    },

    // Unknown paths land on a festival page instead of a blank screen.
    {
        path: '*',
        element: <NotFound />,
    },

]);

export default router;