import {
    createContext,
    useCallback,
    useContext,
    useMemo,
    useState
} from 'react';

const AuthContext = createContext(null);

// The API returns the account id as `id`, while several participant pages
// were written against Mongo-style `_id`. Normalize once, here, so every
// consumer can rely on both fields being present and identical. Without
// this, pages gating their first fetch on `user._id` never load.
const normalizeUser = (userData) => {
    if (!userData || typeof userData !== 'object') return null;

    const id = userData._id || userData.id;
    if (!id) return userData;

    return {
        ...userData,
        id,
        _id: id
    };
};

const readSavedUser = () => {
    try {
        const savedUser = localStorage.getItem('user');
        const token = localStorage.getItem('token');

        // A saved profile without a token is not a session.
        if (!savedUser || !token) return null;

        return normalizeUser(JSON.parse(savedUser));
    } catch {
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        return null;
    }
};

export const AuthProvider = ({ children }) => {

    const [user, setUser] = useState(readSavedUser);

    const [hasToken, setHasToken] = useState(
        () => Boolean(localStorage.getItem('token'))
    );

    const [isLoading, setIsLoading] = useState(false);

    // LOGIN
    const login = useCallback((userData) => {
        const normalizedUser = normalizeUser(userData);
        setUser(normalizedUser);
        setHasToken(Boolean(localStorage.getItem('token')));
        localStorage.setItem('user', JSON.stringify(normalizedUser));
    }, []);

    // LOGOUT
    const logout = useCallback(() => {
        setUser(null);
        setHasToken(false);
        localStorage.removeItem('user');
        localStorage.removeItem('token');
    }, []);

    // UPDATE USER INFORMATION
    // Stable identity (useCallback) matters: pages list updateUser as an
    // effect dependency, so a new function every render re-ran their
    // profile fetch forever and the form never finished loading.
    const updateUser = useCallback((updatedData) => {
        setUser((previousUser) => {
            if (!previousUser) return null;

            const updatedUser = normalizeUser({
                ...previousUser,
                ...updatedData
            });

            localStorage.setItem(
                'user',
                JSON.stringify(updatedUser)
            );

            return updatedUser;
        });
    }, []);

    const value = useMemo(() => ({
        user,
        setUser,
        isAuthenticated: Boolean(user && hasToken),
        isLoading,
        setIsLoading,
        role: user?.role || null,
        login,
        logout,
        updateUser
    }), [user, hasToken, isLoading, login, logout, updateUser]);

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
