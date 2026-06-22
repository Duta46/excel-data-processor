import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { getAuthApiUrl } from '../config/authApi';

interface User {
  id: string;
  email: string | null;
  name: string;
  unit_id: number | null;
  unit_name: string | null;
  role: string;
  created_at?: string;
  is_approved: boolean;
  phone_number: string | null;
  auth_source?: string;
  sso_username?: string | null;
  sso_pegawai_id?: string | null;
  has_unit_mapping?: boolean;
}

interface SignupPayload {
  email: string;
  password: string;
  name: string;
  unitName: string;
  phoneNumber: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (payload: SignupPayload) => Promise<void>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
  isApproved: boolean;
  isAdmin: boolean;
  hasUnitMapping: boolean;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchCurrentUser = useCallback(async () => {
    try {
      const response = await fetch(getAuthApiUrl('auth/me'), {
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        setUser(data.user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    fetchCurrentUser().finally(() => setLoading(false));
  }, [fetchCurrentUser]);

  const login = async (email: string, password: string) => {
    const response = await fetch(getAuthApiUrl('auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Login gagal');
    }

    setUser(data.user);
  };

  const signup = async ({ email, password, name, unitName, phoneNumber }: SignupPayload) => {
    const response = await fetch(getAuthApiUrl('auth/signup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name, unit_name: unitName, phoneNumber }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Registrasi gagal');
    }
  };

  const logout = async () => {
    try {
      await fetch(getAuthApiUrl('auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('sapa_activeHeaderTab');
        localStorage.removeItem('lastSelectedHistoryId');
        localStorage.removeItem('sapa_activeBudgetTab');
        localStorage.removeItem('sapa_activeActivitiesTab');
        localStorage.removeItem('sapa_activities_per_page');
        localStorage.removeItem('sapa_rkb_drafts');
        localStorage.removeItem('sapa_lkbb_drafts');
        localStorage.removeItem('sapa_last_user_id');
        localStorage.removeItem('sapa_last_active_time');
      }
      setUser(null);
    }
  };

  const value: AuthContextType = {
    user,
    loading,
    login,
    signup,
    logout,
    isAuthenticated: !!user,
    isApproved: user?.is_approved ?? false,
    isAdmin: user?.role === 'admin',
    hasUnitMapping:
      user?.role === 'admin'
        ? true
        : user?.has_unit_mapping ?? (user ? user.unit_id !== null : false),
    refreshUser: fetchCurrentUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
