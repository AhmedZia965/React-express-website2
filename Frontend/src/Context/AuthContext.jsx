
import {
    createContext,
    useContext,
    useState,
    useEffect
} from 'react';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {

    const [user, setUser] = useState(() => {
        try {
            const savedUser = localStorage.getItem('user');
            const token = localStorage.getItem('token');

            // A saved profile without a token is not a session.
            if (!savedUser || !token) return null;

            return JSON.parse(savedUser);
        } catch {
            localStorage.removeItem('user');
            localStorage.removeItem('token');
            return null;
        }
    });

    const [hasToken, setHasToken] = useState(
        () => Boolean(localStorage.getItem('token'))
    );

    const [isLoading, setIsLoading] = useState(false);

    // LOGIN
    const login = (userData) => {
        setUser(userData);
        setHasToken(Boolean(localStorage.getItem('token')));
        localStorage.setItem('user', JSON.stringify(userData));
    };

    // LOGOUT
    const logout = () => {
        setUser(null);
        setHasToken(false);
        localStorage.removeItem('user');
        localStorage.removeItem('token');
    };

    // UPDATE USER INFORMATION
    const updateUser = (updatedData) => {
        setUser((previousUser) => {
            if (!previousUser) return null;

            const updatedUser = {
                ...previousUser,
                ...updatedData
            };

            localStorage.setItem(
                'user',
                JSON.stringify(updatedUser)
            );

            return updatedUser;
        });
    };

    const value = {
        user,
        setUser,
        isAuthenticated: Boolean(user && hasToken),
        isLoading,
        setIsLoading,
        role: user?.role || null,
        login,
        logout,
        updateUser
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};

// CUSTOM HOOK
export const useAuth = () => {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error(
            'useAuth must be used inside an AuthProvider'
        );
    }

    return context;
};
