import React, { createContext, useContext, useState, ReactNode } from 'react';
import { ProcessingResult, Activity } from '@/types';

/**
 * Dashboard Context Types
 */
interface DashboardContextType {
    // Budget & Data State
    result: ProcessingResult | null;
    setResult: (result: ProcessingResult | null) => void;
    budgetView: string;
    setBudgetView: (view: string) => void;

    // Activity State
    activities: Activity[];
    setActivities: (activities: Activity[] | ((prev: Activity[]) => Activity[])) => void;
    selectedActivity: Activity | null;
    setSelectedActivity: (activity: Activity | null) => void;

    // UI State
    error: string;
    setError: (error: string) => void;
    isProcessing: boolean;
    setIsProcessing: (processing: boolean) => void;
    isInitializing: boolean;
    setIsInitializing: (initializing: boolean) => void;

    // View Preferences
    maxDepth: number;
    setMaxDepth: (depth: number) => void;
    searchTerm: string;
    setSearchTerm: (term: string) => void;
}

const DashboardContext = createContext<DashboardContextType | undefined>(undefined);

/**
 * DashboardProvider Props
 */
interface DashboardProviderProps {
    children: ReactNode;
}

/**
 * DashboardProvider Component
 * 
 * Provides centralized state management for the dashboard.
 * Eliminates prop drilling and makes state accessible throughout the component tree.
 */
export const DashboardProvider: React.FC<DashboardProviderProps> = ({ children }) => {
    // Budget & Data State
    const [result, setResult] = useState<ProcessingResult | null>(null);
    const [budgetView, setBudgetView] = useState('realisasi-laporan');

    // Activity State
    const [activities, setActivities] = useState<Activity[]>([]);
    const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null);

    // UI State
    const [error, setError] = useState('');
    const [isProcessing, setIsProcessing] = useState(false);
    const [isInitializing, setIsInitializing] = useState(false);

    // View Preferences
    const [maxDepth, setMaxDepth] = useState(3);
    const [searchTerm, setSearchTerm] = useState('');

    const value: DashboardContextType = {
        // Budget & Data
        result,
        setResult,
        budgetView,
        setBudgetView,

        // Activities
        activities,
        setActivities,
        selectedActivity,
        setSelectedActivity,

        // UI State
        error,
        setError,
        isProcessing,
        setIsProcessing,
        isInitializing,
        setIsInitializing,

        // View Preferences
        maxDepth,
        setMaxDepth,
        searchTerm,
        setSearchTerm,
    };

    return (
        <DashboardContext.Provider value={value}>
            {children}
        </DashboardContext.Provider>
    );
};

/**
 * useDashboard Hook
 * 
 * Custom hook to access dashboard context.
 * Must be used within DashboardProvider.
 * 
 * @throws Error if used outside DashboardProvider
 * @returns Dashboard context value
 * 
 * @example
 * ```tsx
 * const { result, setResult, activities } = useDashboard();
 * ```
 */
export const useDashboard = (): DashboardContextType => {
    const context = useContext(DashboardContext);

    if (context === undefined) {
        throw new Error('useDashboard must be used within DashboardProvider');
    }

    return context;
};

export default DashboardContext;
