import React from 'react';
import { Navigate } from 'react-router-dom';

/**
 * App Component
 * 
 * This component now serves as a simple redirect to the dashboard.
 * The actual dashboard logic has been moved to DashboardPage.tsx for better organization.
 * 
 * This file is kept minimal as routing is now handled by AppRoutes.tsx.
 */
const App: React.FC = () => {
  return <Navigate to="/" replace />;
};

export default App;
