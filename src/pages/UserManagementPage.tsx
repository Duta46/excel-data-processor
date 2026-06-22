import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { getAuthApiUrl } from '../config/authApi';
import { getUnits, Unit } from '../services/apiService';
import ConfirmDialog from '../components/ConfirmDialog';

interface User {
  id: string;
  email: string | null;
  name: string;
  unit_id: number | null;
  unit_name: string | null;
  role: string;
  created_at: string;
  is_approved: boolean;
  phone_number?: string;
  auth_source?: 'local' | 'sso' | string;
  sso_username?: string | null;
  sso_pegawai_id?: string | null;
}

const UserManagementPage: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
    type: 'danger' as 'danger' | 'warning' | 'info',
  });
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    unit_name: '',
    unit_id: '' as string | number,
    role: 'user',
    phone_number: '',
    password: '',
    is_approved: true,
  });

  const [expandedUnits, setExpandedUnits] = useState<Set<number | string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');
  const [authFilter, setAuthFilter] = useState<'all' | 'sso' | 'local'>('all');
  const hasInitializedExpand = React.useRef(false);

  // Filter users based on search
  const filteredUsers = React.useMemo(() => {
    const authFilteredUsers =
      authFilter === 'all'
        ? users
        : users.filter(user => (user.auth_source || 'local') === authFilter);

    if (!searchTerm) return authFilteredUsers;
    const lower = searchTerm.toLowerCase();
    return authFilteredUsers.filter(
      user =>
        user.name.toLowerCase().includes(lower) ||
        (user.email || '').toLowerCase().includes(lower) ||
        (user.sso_username || '').toLowerCase().includes(lower) ||
        (user.sso_pegawai_id || '').toLowerCase().includes(lower)
    );
  }, [users, searchTerm, authFilter]);

  const groupedUnitOptions = React.useMemo(() => {
    const unitsWithId = units.filter(
      (unit): unit is Unit & { id: number } => typeof unit.id === 'number'
    );
    const unitMap = new Map<number, Unit>(unitsWithId.map(unit => [unit.id, unit]));

    const getTopLevelUnit = (unit: Unit & { id: number }) => {
      let current: Unit & { id: number } = unit;
      const visited = new Set<number>([current.id]);

      while (typeof current.parent_id === 'number' && unitMap.has(current.parent_id)) {
        const parent = unitMap.get(current.parent_id);
        if (!parent || typeof parent.id !== 'number' || visited.has(parent.id)) break;
        current = parent as Unit & { id: number };
        visited.add(current.id);
      }

      return current;
    };

    const groups = new Map<number, { label: string; topLevelId: number; items: Unit[] }>();

    unitsWithId.forEach(unit => {
      const topLevelUnit = getTopLevelUnit(unit);
      const groupKey = topLevelUnit.id;

      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          label: topLevelUnit.name,
          topLevelId: topLevelUnit.id,
          items: [],
        });
      }

      groups.get(groupKey)!.items.push(unit);
    });

    return Array.from(groups.entries())
      .map(([key, group]) => ({
        key: `top-${key}`,
        label: group.label,
        items: [...group.items].sort((a, b) => {
          if (a.id === group.topLevelId) return -1;
          if (b.id === group.topLevelId) return 1;
          return a.name.localeCompare(b.name, 'id');
        }),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [units]);

  // Expand all units on initial load or when searching
  useEffect(() => {
    if (!loading && units.length > 0) {
      if (!hasInitializedExpand.current || searchTerm) {
        const allIds = units.map(u => u.id).filter((id): id is number => id !== undefined);
        setExpandedUnits(new Set([...allIds, 'null']));
        if (!hasInitializedExpand.current) {
          hasInitializedExpand.current = true;
        }
      }
    }
  }, [loading, units, searchTerm]);

  const toggleUnit = (unitId: number | string) => {
    setExpandedUnits(prev => {
      const next = new Set(prev);
      if (next.has(unitId)) {
        next.delete(unitId);
      } else {
        next.add(unitId);
      }
      return next;
    });
  };
  const { user: currentUser, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isAdmin) {
      navigate('/');
      return;
    }
    fetchData();
  }, [isAdmin, navigate]);

  const fetchData = async () => {
    setLoading(true);
    try {
      await Promise.all([fetchUsers(), fetchUnits()]);
    } catch (err: any) {
      console.error('Error fetching data:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchUnits = async () => {
    try {
      const data = await getUnits();
      setUnits(data);
    } catch (err) {
      console.error('Failed to fetch units:', err);
    }
  };

  const fetchUsers = async () => {
    try {
      const response = await fetch(getAuthApiUrl('auth/users'), {
        credentials: 'include',
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gagal mengambil data user (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      setUsers(data.users);
    } catch (err: any) {
      throw err;
    }
  };

  const handleOpenModal = (user?: User) => {
    if (user) {
      setEditingUser(user);
      setFormData({
        name: user.name,
        email: user.email || '',
        unit_name: user.unit_name || '',
        unit_id: user.unit_id || '',
        phone_number: user.phone_number || '',
        role: user.role,
        password: '',
        is_approved: user.is_approved,
      });
    } else {
      setEditingUser(null);
      setFormData({
        name: '',
        email: '',
        unit_name: '',
        unit_id: '',
        phone_number: '',
        role: 'user',
        password: '',
        is_approved: true,
      });
    }
    setShowModal(true);
  };

  const handleCloseModal = () => {
    setShowModal(false);
    setEditingUser(null);
    setFormData({
      name: '',
      email: '',
      unit_name: '',
      unit_id: '',
      phone_number: '',
      role: 'user',
      password: '',
      is_approved: true,
    });
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    try {
      const url = editingUser
        ? getAuthApiUrl(`auth/users/${editingUser.id}`)
        : getAuthApiUrl('auth/users');

      const method = editingUser ? 'PUT' : 'POST';

      // Find selected unit name
      const selectedUnit = units.find(u => u.id === Number(formData.unit_id));
      const unitName = selectedUnit ? selectedUnit.name : formData.unit_name;

      const body: any = {
        name: formData.name,
        unit_id: formData.unit_id ? Number(formData.unit_id) : null,
        phone_number: formData.phone_number || null,
        role: formData.role,
      };

      const normalizeEmail = (rawEmail: string) => {
        return rawEmail.trim().toLowerCase();
      };

      const normalizedEmail = normalizeEmail(formData.email);
      const isEditingSsoUser = editingUser?.auth_source === 'sso';

      if (!editingUser) {
        body.email = normalizedEmail;
        body.password = formData.password;
      } else if (!isEditingSsoUser && normalizedEmail && normalizedEmail !== editingUser.email) {
        body.email = normalizedEmail;
      }

      if (!isEditingSsoUser && formData.password) {
        body.password = formData.password;
      }

      // always include approval flag when creating/updating from admin UI
      if (typeof formData.is_approved === 'boolean') {
        body.is_approved = formData.is_approved;
      }

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Operasi gagal');
      }

      await fetchUsers();
      handleCloseModal();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const getAuthSourceBadgeColor = (authSource?: string) =>
    authSource === 'sso'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200'
      : 'bg-slate-100 text-slate-700 dark:bg-slate-700/50 dark:text-slate-200';

  const handleDelete = async (userId: string, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Hapus User',
      message: `Apakah Anda yakin ingin menghapus user "${userName}"? Tindakan ini tidak dapat dibatalkan.`,
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));

        try {
          const response = await fetch(getAuthApiUrl(`auth/users/${userId}`), {
            method: 'DELETE',
            credentials: 'include',
          });

          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.error || 'Gagal menghapus user');
          }

          await fetchUsers();
        } catch (err: any) {
          setError(err.message);
        }
      },
      type: 'danger',
    });
  };

  const handleApprove = async (userId: string, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Setujui User',
      message: `Apakah Anda yakin ingin menyetujui user "${userName}" untuk mengakses aplikasi?`,
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));

        try {
          const response = await fetch(getAuthApiUrl(`auth/users/${userId}/approve`), {
            method: 'PUT',
            credentials: 'include',
          });

          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.error || 'Gagal menyetujui user');
          }

          // Update state lokal untuk merefleksikan perubahan
          setUsers(users.map(u => (u.id === userId ? { ...u, is_approved: true } : u)));
        } catch (err: any) {
          setError(err.message);
        }
      },
      type: 'info',
    });
  };

  const getRoleBadgeColor = (role: string) => {
    switch (role) {
      case 'admin':
        return 'border border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-500/30 dark:bg-purple-500/15 dark:text-purple-200';
      case 'user':
        return 'border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200';
      case 'viewer':
        return 'border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-700/50 dark:text-slate-200';
      default:
        return 'border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-700/50 dark:text-slate-200';
    }
  };

  const getStatusBadgeColor = (isApproved: boolean) => {
    return isApproved
      ? 'border border-green-200 bg-green-50 text-green-700 dark:border-green-500/30 dark:bg-green-500/15 dark:text-green-200'
      : 'border border-yellow-200 bg-yellow-50 text-yellow-700 dark:border-yellow-500/30 dark:bg-yellow-500/15 dark:text-yellow-200';
  };

  if (loading) {
    return (
      <div className="app-page flex min-h-screen items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600 dark:text-slate-400">Memuat data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-page">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h1 className="text-3xl font-bold text-gray-800 dark:text-slate-100">
                Manajemen User
              </h1>
              <p className="mt-2 text-gray-600 dark:text-slate-400">Kelola akun pengguna sistem</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate('/')}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium text-gray-700 transition hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Kembali ke Dasbor
              </button>
              <button
                onClick={() => handleOpenModal()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition"
              >
                + Tambah User
              </button>
              <button
                onClick={logout}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-medium rounded-lg transition"
              >
                Logout
              </button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative max-w-md">
            <input
              type="text"
              placeholder="Cari nama, email, username SSO, atau pegawai_id..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-4 text-gray-900 outline-none shadow-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <svg
              className="absolute left-3 top-2.5 h-5 w-5 text-gray-400 dark:text-slate-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {[
              { key: 'all', label: `Semua (${users.length})` },
              {
                key: 'sso',
                label: `SSO (${users.filter(user => (user.auth_source || 'local') === 'sso').length})`
              },
              {
                key: 'local',
                label: `Lokal (${users.filter(user => (user.auth_source || 'local') !== 'sso').length})`
              }
            ].map(option => (
              <button
                key={option.key}
                type="button"
                onClick={() => setAuthFilter(option.key as 'all' | 'sso' | 'local')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  authFilter === option.key
                    ? 'bg-blue-600 text-white'
                    : 'border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>



        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:shadow-none">
          <div className="overflow-x-auto">
            <table className="app-table min-w-full divide-y divide-gray-200 dark:divide-slate-800">
              <thead className="bg-gray-50 dark:bg-slate-950">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-slate-400">
                    Nama
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Email
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Nomor WhatsApp
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Role
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Terdaftar
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white dark:divide-slate-800 dark:bg-slate-900">
                {(() => {
                  // 1. Group users by unit_id
                  const usersByUnit = filteredUsers.reduce(
                    (acc, user) => {
                      const key = user.unit_id ?? 'null';
                      if (!acc[key]) acc[key] = [];
                      acc[key].push(user);
                      return acc;
                    },
                    {} as Record<string | number, User[]>
                  );

                  // 2. Build hierarchy helpers
                  const rootUnits = units
                    .filter(u => !u.parent_id)
                    .sort((a, b) => a.name.localeCompare(b.name));
                  const childUnitsByParent = units.reduce(
                    (acc, u) => {
                      if (u.parent_id) {
                        if (!acc[u.parent_id]) acc[u.parent_id] = [];
                        acc[u.parent_id].push(u);
                      }
                      return acc;
                    },
                    {} as Record<number, Unit[]>
                  );

                  const rows: React.ReactNode[] = [];
                  const processedUnitIds = new Set<number>();

                  const countUsersInSubtree = (unit: Unit): number => {
                    const directCount = usersByUnit[unit.id!]?.length || 0;
                    const childCount = (childUnitsByParent[unit.id!] || []).reduce(
                      (sum, child) => sum + countUsersInSubtree(child),
                      0
                    );
                    return directCount + childCount;
                  };

                  // Helper render function for user rows
                  const renderUserRows = (unitUsers: User[]) => {
                    return unitUsers.map(user => (
                      <tr
                        key={user.id}
                        className="transition-all duration-200 hover:bg-gray-50 dark:hover:bg-slate-800/60"
                      >
                        <td className="px-6 py-2 whitespace-nowrap pl-10">
                          <div className="text-sm font-medium text-gray-900 dark:text-slate-100">
                            {user.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${getAuthSourceBadgeColor(user.auth_source)}`}
                            >
                              {user.auth_source === 'sso' ? 'SSO' : 'Lokal'}
                            </span>
                            {user.auth_source === 'sso' && user.sso_username ? (
                              <span className="text-xs text-gray-500 dark:text-slate-400">
                                {user.sso_username}
                                {user.sso_pegawai_id ? ` • pegawai_id ${user.sso_pegawai_id}` : ''}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-6 py-2 whitespace-nowrap">
                          <div className="text-sm text-gray-600 dark:text-slate-400">
                            {user.email || '-'}
                          </div>
                        </td>
                        <td className="px-6 py-2 whitespace-nowrap">
                          <div className="text-sm text-gray-600 dark:text-slate-400">
                            {user.phone_number || '-'}
                          </div>
                        </td>
                        <td className="px-6 py-2 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-xs font-medium ${getRoleBadgeColor(user.role)}`}
                            >
                              {user.role}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-2 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-medium ${getStatusBadgeColor(user.is_approved)}`}
                          >
                            {user.is_approved ? 'Aktif' : 'Menunggu'}
                          </span>
                        </td>
                        <td className="px-6 py-2 whitespace-nowrap">
                          <div className="text-sm text-gray-600 dark:text-slate-400">
                            {new Date(user.created_at).toLocaleDateString('id-ID')}
                          </div>
                        </td>
                        <td className="px-6 py-2 whitespace-nowrap text-right text-sm font-medium">
                          <div className="flex items-center justify-end gap-3">
                            {!user.is_approved && (
                              <button
                                onClick={() => handleApprove(user.id, user.name)}
                                className="rounded border border-green-200 bg-green-50 px-2 py-0.5 text-xs text-green-600 hover:text-green-900 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-200 dark:hover:text-green-100"
                              >
                                Setujui
                              </button>
                            )}
                            <button
                              onClick={() => handleOpenModal(user)}
                              className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs text-blue-600 hover:text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:text-blue-100"
                            >
                              Edit
                            </button>
                            {user.id !== currentUser?.id && (
                              <button
                                onClick={() => handleDelete(user.id, user.name)}
                                className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs text-red-600 hover:text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200 dark:hover:text-red-100"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ));
                  };

                  const renderUnitSection = (unit: Unit, depth = 0) => {
                    const unitUsers = usersByUnit[unit.id!] || [];
                    const children = (childUnitsByParent[unit.id!] || []).sort((a, b) =>
                      a.name.localeCompare(b.name)
                    );
                    const totalUsers = countUsersInSubtree(unit);
                    if (totalUsers === 0) return;

                    processedUnitIds.add(unit.id!);
                    const isExpanded = expandedUnits.has(unit.id!);
                    const isRoot = depth === 0;

                    rows.push(
                      <tr
                        key={`header-${unit.id}`}
                        className={`cursor-pointer border-b transition-colors ${
                          isRoot
                            ? 'border-gray-200 bg-gray-100 hover:bg-gray-200 dark:border-slate-700 dark:bg-slate-800/90 dark:hover:bg-slate-800'
                            : 'border-gray-100 bg-gray-50 hover:bg-gray-100 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                        }`}
                        onClick={() => toggleUnit(unit.id!)}
                      >
                        <td
                          colSpan={7}
                          className={`px-6 py-2 text-sm ${
                            isRoot
                              ? 'bg-blue-50/50 font-bold text-gray-800 dark:bg-blue-500/10 dark:text-slate-100'
                              : 'border-l-4 border-l-blue-100 font-semibold italic text-gray-700 dark:border-l-blue-500/30 dark:text-slate-300'
                          }`}
                          style={{ paddingLeft: isRoot ? undefined : `${3 + depth * 1.25}rem` }}
                        >
                          <div className="flex items-center gap-2 select-none">
                            <svg
                              className={`${isRoot ? 'h-4 w-4' : 'h-3.5 w-3.5'} ${
                                isExpanded ? '' : '-rotate-90'
                              } transform text-gray-600 dark:text-slate-400`}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M19 9l-7 7-7-7"
                              />
                            </svg>
                            {isRoot ? unit.name : `↳ ${unit.name}`}{' '}
                            <span className="font-normal text-gray-500 dark:text-slate-400">
                              ({unitUsers.length} user langsung, {totalUsers} total)
                            </span>
                          </div>
                        </td>
                      </tr>
                    );

                    if (!isExpanded) return;

                    rows.push(...renderUserRows(unitUsers));
                    children.forEach(child => renderUnitSection(child, depth + 1));
                  };

                  // 3. Iterate Root Units recursively
                  rootUnits.forEach(root => renderUnitSection(root));

                  // 4. Handle "Tanpa Unit"
                  const usersNoUnit = usersByUnit['null'] || [];
                  if (usersNoUnit.length > 0) {
                    const isExpanded = expandedUnits.has('null');
                    rows.push(
                      <tr
                        key="header-no-unit"
                        className="cursor-pointer border-b border-gray-200 bg-gray-100 transition-colors hover:bg-gray-200 dark:border-slate-700 dark:bg-slate-800/90 dark:hover:bg-slate-800"
                        onClick={() => toggleUnit('null')}
                      >
                        <td
                          colSpan={7}
                          className="bg-gray-100 px-6 py-2 text-sm font-bold text-gray-800 dark:bg-slate-800/90 dark:text-slate-100"
                        >
                          <div className="flex items-center gap-2 select-none">
                            {isExpanded ? (
                              <svg
                                className="h-4 w-4 text-gray-600 dark:text-slate-400"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 9l-7 7-7-7"
                                />
                              </svg>
                            ) : (
                              <svg
                                className="h-4 w-4 -rotate-90 transform text-gray-600 dark:text-slate-400"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 9l-7 7-7-7"
                                />
                              </svg>
                            )}
                            Tanpa Unit ({usersNoUnit.length})
                          </div>
                        </td>
                      </tr>
                    );
                    if (isExpanded) {
                      rows.push(...renderUserRows(usersNoUnit));
                    }
                  }

                  // 5. Handle Orphans (Units not found in hierarchy)
                  Object.keys(usersByUnit).forEach(key => {
                    if (key === 'null') return;
                    const unitId = Number(key);
                    const unitExists = units.some(u => u.id === unitId);

                    if (!unitExists) {
                      const orphanedUsers = usersByUnit[key];
                      const isExpanded = expandedUnits.has(key);
                      rows.push(
                        <tr
                          key={`header-unknown-${key}`}
                          className="cursor-pointer border-b border-gray-200 bg-gray-100 transition-colors hover:bg-gray-200 dark:border-slate-700 dark:bg-slate-800/90 dark:hover:bg-slate-800"
                          onClick={() => toggleUnit(key)}
                        >
                          <td
                            colSpan={7}
                            className="bg-red-50 px-6 py-2 text-sm font-bold text-gray-500 dark:bg-red-500/10 dark:text-red-200"
                          >
                            <div className="flex items-center gap-2 select-none">
                              {isExpanded ? (
                                <svg
                                  className="h-4 w-4 text-gray-600 dark:text-slate-400"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M19 9l-7 7-7-7"
                                  />
                                </svg>
                              ) : (
                                <svg
                                  className="h-4 w-4 -rotate-90 transform text-gray-600 dark:text-slate-400"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M19 9l-7 7-7-7"
                                  />
                                </svg>
                              )}
                              Unit ID: {key} (Tidak Dikenal) ({orphanedUsers.length})
                            </div>
                          </td>
                        </tr>
                      );
                      if (isExpanded) {
                        rows.push(...renderUserRows(orphanedUsers));
                      }
                    }
                  });

                  return rows;
                })()}
              </tbody>
            </table>
          </div>

          {filteredUsers.length === 0 && (
            <div className="text-center py-12">
              <p className="text-gray-500 dark:text-slate-400">
                {searchTerm
                  ? 'Tidak ada user yang cocok dengan pencarian'
                  : 'Belum ada user terdaftar'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Modal */}
      {showModal && (
        <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="app-modal w-full max-w-md rounded-xl p-6">
            <h2 className="mb-4 text-xl font-semibold text-gray-800 dark:text-slate-100">
              {editingUser ? 'Edit User' : 'Tambah User Baru'}
            </h2>



            <form onSubmit={handleSubmit} className="space-y-4">
              {editingUser?.auth_source === 'sso' && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  Akun ini berasal dari SSO. Email dan password tidak dikelola dari panel admin.
                  {' '}
                  Identifier SSO:
                  {' '}
                  <span className="font-medium">{editingUser.sso_username || '-'}</span>
                  {editingUser.sso_pegawai_id ? ` • pegawai_id ${editingUser.sso_pegawai_id}` : ''}
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Nama Lengkap <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  required
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Email {!editingUser || editingUser.auth_source !== 'sso' ? <span className="text-red-500">*</span> : null}
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={e =>
                    setFormData({ ...formData, email: e.target.value.replace(/\s+/g, '') })
                  }
                  required={!editingUser}
                  disabled={!!editingUser}
                  placeholder={editingUser?.auth_source === 'sso' ? 'Tidak tersedia dari SSO' : 'alamat@email.com'}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Unit Kerja
                </label>
                <select
                  value={formData.unit_id}
                  onChange={e => setFormData({ ...formData, unit_id: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">-- Pilih Unit --</option>
                  {groupedUnitOptions.map(group => (
                    <optgroup key={group.key} label={group.label}>
                      {group.items.map(unit => (
                        <option key={unit.id} value={unit.id}>
                          {unit.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <p className="mt-1 text-xs text-gray-500 dark:text-slate-500">
                  Pilih unit untuk mengatur hak akses data.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Nomor WhatsApp
                </label>
                <input
                  type="tel"
                  value={formData.phone_number}
                  onChange={e => setFormData({ ...formData, phone_number: e.target.value })}
                  placeholder="628123456789"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-slate-500">
                  Format: 628123456789 (tanpa + dan spasi)
                </p>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Role <span className="text-red-500">*</span>
                </label>
                <select
                  value={formData.role}
                  onChange={e => setFormData({ ...formData, role: e.target.value })}
                  required
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>

              {editingUser && (
                <div>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={formData.is_approved}
                      onChange={e => setFormData({ ...formData, is_approved: e.target.checked })}
                      className="h-4 w-4 rounded text-blue-600 border-gray-300 focus:ring-blue-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-slate-300">
                      Disetujui (boleh akses aplikasi)
                    </span>
                  </label>
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-300">
                  Password {!editingUser && <span className="text-red-500">*</span>}
                </label>
                <input
                  type="password"
                  value={formData.password}
                  onChange={e => setFormData({ ...formData, password: e.target.value })}
                  required={!editingUser}
                  disabled={editingUser?.auth_source === 'sso'}
                  placeholder={
                    editingUser?.auth_source === 'sso'
                      ? 'Password dikelola oleh SSO'
                      : editingUser
                        ? 'Kosongkan jika tidak ingin mengubah'
                        : 'Minimal 6 karakter'
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-gray-700 transition hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition"
                >
                  {editingUser ? 'Update' : 'Tambah'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
        type={confirmDialog.type}
      />
      <ConfirmDialog
        isOpen={!!error}
        title="Terjadi Kesalahan"
        message={error}
        onConfirm={() => setError('')}
        onCancel={() => setError('')}
        type="danger"
        confirmText="Tutup"
        showCancel={false}
      />
    </div>
  );
};

export default UserManagementPage;
