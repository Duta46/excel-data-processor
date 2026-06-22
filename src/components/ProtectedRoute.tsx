import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requireAdmin?: boolean;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, requireAdmin = false }) => {
  const { isAuthenticated, isApproved, isAdmin, hasUnitMapping, user, logout, loading } = useAuth();

  if (loading) {
    return (
      <div className="app-page flex min-h-screen items-center justify-center">
        <div className="app-surface rounded-2xl border border-slate-200/80 px-8 py-7 text-center shadow-xl dark:border-slate-800">
          <div className="inline-block h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600"></div>
          <p className="mt-4 text-slate-600 dark:text-slate-300">Memuat...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !isApproved) {
    // Jika tidak terautentikasi ATAU tidak disetujui, arahkan ke halaman login.
    return <Navigate to="/login" replace />;
  }

  if (requireAdmin && !isAdmin) {
    // Jika rute memerlukan admin tetapi pengguna bukan admin, arahkan ke dasbor utama.
    return <Navigate to="/" replace />;
  }

  if (!isAdmin && !hasUnitMapping) {
    return (
      <div className="app-page flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="app-surface w-full max-w-xl rounded-3xl border border-amber-200 bg-white p-8 shadow-xl">
          <div className="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.8}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v4m0 4h.01M10.29 3.86l-7.5 13A1 1 0 003.66 18h16.68a1 1 0 00.87-1.5l-7.5-13a1 1 0 00-1.74 0z"
              />
            </svg>
          </div>
          <h1 className="text-2xl font-semibold text-slate-900">Akses menunggu pemetaan unit</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Akun Anda berhasil masuk, tetapi belum ditetapkan ke unit lokal SAPA AI. Hubungi
            admin untuk menetapkan unit sebelum mengakses dashboard.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => logout()}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
            >
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default ProtectedRoute;
