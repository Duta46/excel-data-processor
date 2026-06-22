// Example of how to use DashboardContext in a component

import React from 'react';
import { useDashboard } from '@/contexts/DashboardContext';

/**
 * Example Component Using Dashboard Context
 * 
 * This demonstrates how to consume the DashboardContext in any component.
 * No need to pass props down the component tree - just use the hook!
 */
const ExampleDashboardComponent: React.FC = () => {
    // Access all dashboard state with one hook call
    const {
        result,
        setResult,
        activities,
        setActivities,
        budgetView,
        setBudgetView,
        error,
        setError,
        isProcessing,
        maxDepth,
        searchTerm,
    } = useDashboard();

    // Example: Update budget view
    const handleViewChange = (newView: string) => {
        setBudgetView(newView);
    };

    // Example: Add new activity
    const handleAddActivity = (newActivity: any) => {
        setActivities(prev => [...prev, newActivity]);
    };

    return (
        <div>
            <h2>Dashboard Component</h2>
            <p>Current View: {budgetView}</p>
            <p>Total Activities: {activities.length}</p>
            <p>Max Depth: {maxDepth}</p>
            {error && <div className="error">{error}</div>}
            {isProcessing && <div>Processing...</div>}
        </div>
    );
};

export default ExampleDashboardComponent;
