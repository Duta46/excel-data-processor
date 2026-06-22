import React, { ReactNode } from 'react';

interface DashboardLayoutProps {
  children: ReactNode;
  header?: ReactNode;
}

/**
 * DashboardLayout Component
 *
 * Provides the main layout structure for the dashboard pages.
 * Includes header and main content area.
 */
const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children, header }) => {
  return (
    <div className="app-page bg-gray-50 dark:bg-transparent">
      {/* Header Section */}
      {header && (
        <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-950/85 dark:shadow-none">
          {header}
        </header>
      )}

      {/* Main Content */}
      <main className="container mx-auto px-4 py-6 max-w-7xl">{children}</main>
    </div>
  );
};

export default DashboardLayout;
