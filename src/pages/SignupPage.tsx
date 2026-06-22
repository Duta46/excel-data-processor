import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const SignupPage: React.FC = () => {
  const [formData, setFormData] = useState({
    name: '',
    username: '',
    unitName: '',
    password: '',
    confirmPassword: '',
    phoneNumber: '',
  });

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { signup } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const email = formData.username;

    if (!formData.username) {
      setError('Nama pengguna email tidak boleh kosong');
      return;
    }

    if (!formData.unitName) {
      setError('Unit Kerja wajib diisi');
      return;
    }

    if (formData.password.length < 6) {
      setError('Password minimal 6 karakter');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Password dan konfirmasi password tidak sama');
      return;
    }

    if (!formData.phoneNumber) {
      setError('Nomor WhatsApp wajib diisi');
      return;
    }

    setLoading(true);

    try {
      await signup({
        email,
        password: formData.password,
        name: formData.name,
        unitName: formData.unitName,
        phoneNumber: formData.phoneNumber,
      });
      navigate('/login', {
        state: {
          message: 'Pendaftaran berhasil! Silakan login.',
        },
      });
    } catch (err: any) {
      setError(err.message || 'Registrasi gagal');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-page relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 via-white to-indigo-50 p-4 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="pointer-events-none absolute -left-16 top-10 h-48 w-48 rounded-full bg-indigo-200/50 blur-3xl dark:bg-indigo-500/10" />
      <div className="pointer-events-none absolute -right-10 bottom-8 h-56 w-56 rounded-full bg-sky-200/40 blur-3xl dark:bg-sky-500/10" />

      <div className="app-surface relative z-10 w-full max-w-md rounded-3xl p-8">
        <div className="text-center mb-8">
          <h1 className="mb-2 text-3xl font-bold text-slate-900 dark:text-slate-100">
            Daftar Akun Baru
          </h1>
          <p className="text-slate-600 dark:text-slate-400">Silakan lengkapi data Anda</p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-400/30 dark:bg-red-500/10">
            <p className="text-sm text-red-600 dark:text-red-200">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="name"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Nama Lengkap <span className="text-red-500">*</span>
            </label>
            <input
              id="name"
              name="name"
              type="text"
              value={formData.name}
              onChange={handleChange}
              placeholder="Masukkan nama lengkap"
              required
              className="app-input w-full rounded-lg px-4 py-2.5 text-sm transition"
            />
          </div>

          <div>
            <label
              htmlFor="email-username"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Email <span className="text-red-500">*</span>
            </label>
            <input
              id="email-username"
              name="username"
              type="email"
              value={formData.username}
              onChange={handleChange}
              placeholder="alamat@email.com"
              required
              className="app-input w-full rounded-lg px-4 py-2.5 text-sm transition"
            />
          </div>

          <div>
            <label
              htmlFor="unitName"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Unit Kerja <span className="text-red-500">*</span>
            </label>
            <input
              id="unitName"
              name="unitName"
              type="text"
              value={formData.unitName}
              onChange={handleChange}
              placeholder="Masukkan unit kerja Anda"
              required
              className="app-input w-full rounded-lg px-4 py-2.5 text-sm transition"
            />
          </div>

          <div>
            <label
              htmlFor="phoneNumber"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Nomor WhatsApp <span className="text-red-500">*</span>
            </label>
            <input
              id="phoneNumber"
              name="phoneNumber"
              type="tel"
              inputMode="tel"
              value={formData.phoneNumber}
              onChange={handleChange}
              placeholder="Contoh: 628123456789"
              required
              className="app-input w-full rounded-lg px-4 py-2.5 text-sm transition"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Password <span className="text-red-500">*</span>
            </label>
            <input
              id="password"
              name="password"
              type="password"
              value={formData.password}
              onChange={handleChange}
              placeholder="Minimal 6 karakter"
              required
              className="app-input w-full rounded-lg px-4 py-2.5 text-sm transition"
            />
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Konfirmasi Password <span className="text-red-500">*</span>
            </label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              value={formData.confirmPassword}
              onChange={handleChange}
              placeholder="Ulangi password"
              required
              className="app-input w-full rounded-lg px-4 py-2.5 text-sm transition"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Memproses...' : 'Daftar'}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sudah punya akun?{' '}
            <Link to="/login" className="text-blue-600 hover:text-blue-700 font-medium">
              Login di sini
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default SignupPage;
