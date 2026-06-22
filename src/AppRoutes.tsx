import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import InitializingSpinner from './components/InitializingSpinner';
import { DashboardProvider } from './contexts/DashboardContext';
import { useAuth } from './contexts/AuthContext';

// Lazy load dashboard and other pages for better performance
const LoginPage = lazy(() => import('./pages/LoginPage'));
const SignupPage = lazy(() => import('./pages/SignupPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AccountSettingsPage = lazy(() => import('./pages/AccountSettingsPage'));
const UserManagementPage = lazy(() => import('./pages/UserManagementPage'));
const UnitManagementPage = lazy(() => import('./pages/admin/UnitManagementPage').then(module => ({ default: module.UnitManagementPage })));
const PKManagementPage = lazy(() => import('./pages/admin/PKManagementPage').then(module => ({ default: module.PKManagementPage })));
const MasterOptionsPage = lazy(() => import('./pages/admin/MasterOptionsPage'));
const SystemSettingsPage = lazy(() => import('./pages/admin/SystemSettingsPage'));
const AiSettingsPage = lazy(() => import('./pages/AiSettingsPage'));
const ArticlesManagementPage = lazy(() => import('./pages/admin/ArticlesManagementPage'));

/**
 * AppRoutes Component
 * 
 * Centralized routing configuration for the application.
 * Uses React Router v6 with lazy loading for better performance.
 */
const AppRoutes: React.FC = () => {
    const { user, isAuthenticated } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    // Session and activity tracking to handle page redirects and tab resets
    useEffect(() => {
        if (!isAuthenticated || !user) return;

        const ONE_DAY_MS = 24 * 60 * 60 * 1000; // 24 hours
        const now = Date.now();

        const lastActiveStr = localStorage.getItem('sapa_last_active_time');
        const lastUserId = localStorage.getItem('sapa_last_user_id');
        const currentUserId = String(user.id);

        let shouldReset = false;

        // Check if user has changed (login logout login other user)
        if (lastUserId && lastUserId !== currentUserId) {
            shouldReset = true;
        }

        // Check if last active time is older than 24 hours (1 day)
        if (lastActiveStr) {
            const lastActive = parseInt(lastActiveStr, 10);
            if (!isNaN(lastActive) && now - lastActive > ONE_DAY_MS) {
                shouldReset = true;
            }
        } else {
            // First time tracking or cleared session, initialize it
            localStorage.setItem('sapa_last_active_time', now.toString());
        }

        if (shouldReset) {
            // Clear dashboard/routing state
            localStorage.removeItem('sapa_activeHeaderTab');
            localStorage.removeItem('lastSelectedHistoryId');
            localStorage.removeItem('sapa_activeBudgetTab');
            localStorage.removeItem('sapa_activeActivitiesTab');
            localStorage.removeItem('sapa_activities_per_page');
            localStorage.removeItem('sapa_rkb_drafts');
            localStorage.removeItem('sapa_lkbb_drafts');
            
            // Redirect to dashboard page if user is not already there
            if (location.pathname !== '/') {
                navigate('/', { replace: true });
            }
        }

        // Save current user ID and current timestamp as last active
        localStorage.setItem('sapa_last_user_id', currentUserId);
        localStorage.setItem('sapa_last_active_time', now.toString());

        // Setup global event listeners to track user activity (throttled to 1 minute)
        let lastUpdate = Date.now();
        const updateActivity = () => {
            const timeNow = Date.now();
            if (timeNow - lastUpdate > 60000) { // 1 minute throttle
                localStorage.setItem('sapa_last_active_time', timeNow.toString());
                lastUpdate = timeNow;
            }
        };

        window.addEventListener('mousedown', updateActivity);
        window.addEventListener('keydown', updateActivity);
        window.addEventListener('scroll', updateActivity);
        window.addEventListener('click', updateActivity);

        return () => {
            window.removeEventListener('mousedown', updateActivity);
            window.removeEventListener('keydown', updateActivity);
            window.removeEventListener('scroll', updateActivity);
            window.removeEventListener('click', updateActivity);
        };
    }, [user, isAuthenticated, location.pathname, navigate]);

    return (
        <Suspense fallback={<InitializingSpinner />}>
            <Routes>
                {/* Public Routes */}
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />

                {/* Protected Routes */}
                <Route
                    path="/"
                    element={
                        <ProtectedRoute>
                            <DashboardProvider>
                                <DashboardPage />
                            </DashboardProvider>
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/account"
                    element={
                        <ProtectedRoute>
                            <AccountSettingsPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/account/ai"
                    element={
                        <ProtectedRoute>
                            <AiSettingsPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/users"
                    element={
                        <ProtectedRoute requireAdmin>
                            <UserManagementPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/admin/units"
                    element={
                        <ProtectedRoute requireAdmin>
                            <UnitManagementPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/admin/pks"
                    element={
                        <ProtectedRoute requireAdmin>
                            <PKManagementPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/admin/options"
                    element={
                        <ProtectedRoute requireAdmin>
                            <MasterOptionsPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/admin/settings"
                    element={
                        <ProtectedRoute requireAdmin>
                            <SystemSettingsPage />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/admin/articles"
                    element={
                        <ProtectedRoute requireAdmin>
                            <ArticlesManagementPage />
                        </ProtectedRoute>
                    }
                />

                {/* Fallback - redirect to home */}
                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
        </Suspense>
    );
};

export default AppRoutes;
