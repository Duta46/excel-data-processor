import React, { createContext, useContext, useState, ReactNode, useMemo, useCallback, useEffect } from 'react';
import { getAvailableYears } from '../services/apiService';

/**
 * Year Context Types
 */
interface YearContextType {
    selectedYear: number;
    setSelectedYear: (year: number) => void;
    availableYears: number[];
}

const YearContext = createContext<YearContextType | undefined>(undefined);

/**
 * YearProvider Props
 */
interface YearProviderProps {
    children: ReactNode;
}

/**
 * YearProvider Component
 * 
 * Provides centralized year selection for the entire application.
 * Default year is the current year when the app is accessed.
 */
export const YearProvider: React.FC<YearProviderProps> = ({ children }) => {
    // Default to current year
    const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
    const [availableYears, setAvailableYears] = useState<number[]>([]);

    // Load available years from API
    useEffect(() => {
        const loadYears = async () => {
            try {
                const years = await getAvailableYears();
                setAvailableYears(years);
            } catch (err) {
                console.error("Failed to load years", err);
                const current = new Date().getFullYear();
                setAvailableYears([current, current + 1]);
            }
        };
        loadYears();
    }, []);

    const handleSetYear = useCallback((year: number) => {
        setSelectedYear(year);
    }, []);

    const value: YearContextType = useMemo(() => ({
        selectedYear,
        setSelectedYear: handleSetYear,
        availableYears,
    }), [selectedYear, handleSetYear, availableYears]);

    return (
        <YearContext.Provider value={value}>
            {children}
        </YearContext.Provider>
    );
};

/**
 * useYear Hook
 * 
 * Custom hook to access year context.
 * Must be used within YearProvider.
 * 
 * @throws Error if used outside YearProvider
 * @returns Year context value
 * 
 * @example
 * ```tsx
 * const { selectedYear, setSelectedYear, availableYears } = useYear();
 * ```
 */
export const useYear = (): YearContextType => {
    const context = useContext(YearContext);

    if (context === undefined) {
        throw new Error('useYear must be used within YearProvider');
    }

    return context;
};

export default YearContext;
