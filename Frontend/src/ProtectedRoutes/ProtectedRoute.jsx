
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from "../Context/AuthContext";

function ProtectedRoute({ allowedRoles }) {
    const { user, isAuthenticated, isLoading } = useAuth();
    const location = useLocation();

    // Wait while authentication is being checked
    if (isLoading) {
        return <div>Loading...</div>;
    }

    // Redirect unauthenticated users to Login
    if (!isAuthenticated) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    // Check whether the user's role is allowed
    if (!allowedRoles.includes(user?.role)) {
        switch (user?.role) {
            case 'Admin':
                return <Navigate to="/admin" replace />;

            case 'Organizer':
                return <Navigate to="/organizer" replace />;

            case 'Participant':
                return <Navigate to="/participant" replace />;

            case 'Judge':
                return <Navigate to="/judge" replace />;

            default:
                return <Navigate to="/login" replace />;
        }
    }

    return <Outlet />;
}

export default ProtectedRoute;
