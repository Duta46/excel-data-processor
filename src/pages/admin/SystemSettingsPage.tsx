import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSetting, saveSetting } from '@/services/apiService';
import { useAuth } from '@/contexts/AuthContext';

const MAX_DATE_SETTING_KEY = 'rkbMaxDate';
const DEFAULT_MAX_DATE = 5;

const SystemSettingsPage: React.FC = () => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [rkbMaxDate, setRkbMaxDate] = useState<number>(DEFAULT_MAX_DATE);
    const [rkbDeadlineEnabled, setRkbDeadlineEnabled] = useState<boolean>(true);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        const loadSettings = async () => {
            try {
                const [maxDateSetting, enabledSetting] = await Promise.all([
                    getSetting(MAX_DATE_SETTING_KEY, '0'),
                    getSetting('rkbDeadlineEnabled', '0')
                ]);
                if (maxDateSetting) {
                    setRkbMaxDate(parseInt(maxDateSetting, 10));
                }
                if (enabledSetting) {
                    setRkbDeadlineEnabled(enabledSetting !== 'false');
                }
            } catch (error) {
                console.error('Failed to load system settings:', error);
            }
        };

        loadSettings();
    }, []);

    const handleSave = async () => {
        if (!user?.id) return;

        // Validasi batas tanggal 1-31 jika batas waktu aktif
        if (rkbDeadlineEnabled && (rkbMaxDate < 1 || rkbMaxDate > 31 || isNaN(rkbMaxDate))) {
            setMessage({ type: 'error', text: 'Gagal: Batas tanggal harus berada di antara 1 dan 31.' });
            return;
        }

        setIsSaving(true);
        setMessage(null);

        try {
            await Promise.all([
                saveSetting(MAX_DATE_SETTING_KEY, rkbMaxDate.toString(), '0'),
                saveSetting('rkbDeadlineEnabled', rkbDeadlineEnabled.toString(), '0')
            ]);
            
            setMessage({ type: 'success', text: 'Pengaturan berhasil disimpan!' });
            
            setTimeout(() => {
                setMessage(null);
            }, 3000);
        } catch (error) {
            console.error('Error saving setting:', error);
            setMessage({ type: 'error', text: 'Gagal menyimpan pengaturan.' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="app-page">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
                <div className="flex justify-between items-center mb-6">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-slate-50">
                            Pengaturan Sistem
                        </h1>
                        <p className="mt-2 text-sm text-gray-500 dark:text-slate-400">
                            Kelola konfigurasi global aplikasi.
                        </p>
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate('/')}
                            className="rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium text-gray-700 transition hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                            Kembali ke Dasbor
                        </button>
                    </div>
                </div>

                <div className="app-card rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/50">
                    <div className="border-b border-slate-200 px-6 py-5 dark:border-slate-800">
                        <h2 className="text-base font-semibold leading-6 text-gray-900 dark:text-white">
                            Pengaturan RKB
                        </h2>
                        <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                            Konfigurasi batasan waktu pengisian RKB setiap bulannya.
                        </p>
                    </div>
                    
                    <div className="px-6 py-6 space-y-6">
                        {message && (
                            <div className={`p-4 rounded-md ${
                                message.type === 'success' 
                                ? 'bg-green-50 text-green-800 border border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-900' 
                                : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-900'
                            }`}>
                                <p className="text-sm font-medium">{message.text}</p>
                            </div>
                        )}

                        <div className="space-y-6">
                            <div className="flex items-start">
                                <div className="flex h-6 items-center">
                                    <input
                                        id="rkb-deadline-enabled"
                                        name="rkb-deadline-enabled"
                                        type="checkbox"
                                        checked={rkbDeadlineEnabled}
                                        onChange={(e) => setRkbDeadlineEnabled(e.target.checked)}
                                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:ring-offset-slate-900 cursor-pointer"
                                    />
                                </div>
                                <div className="ml-3 text-sm leading-6">
                                    <label htmlFor="rkb-deadline-enabled" className="font-medium text-gray-900 dark:text-slate-200 cursor-pointer">
                                        Aktifkan Batasan Waktu Pengisian RKB
                                    </label>
                                    <p className="text-gray-500 dark:text-slate-400">
                                        Batasi pengisian dan pengeditan RKB bulanan hingga tanggal tertentu. Jika dinonaktifkan, RKB dapat diisi kapan saja tanpa batasan tanggal.
                                    </p>
                                </div>
                            </div>

                            {rkbDeadlineEnabled && (
                                <div className="grid grid-cols-1 gap-y-6 sm:grid-cols-2 sm:gap-x-8 transition-all duration-300 ease-in-out">
                                    <div>
                                        <label htmlFor="rkb-max-date" className="block text-sm font-medium leading-6 text-gray-900 dark:text-slate-200">
                                            Batas Tanggal Pengisian RKB
                                        </label>
                                        <div className="mt-2 flex rounded-md shadow-sm">
                                            <span className="inline-flex items-center rounded-l-md border border-r-0 border-slate-300 px-3 text-slate-500 sm:text-sm dark:border-slate-600 dark:bg-slate-800">
                                                Tanggal
                                            </span>
                                            <input
                                                type="number"
                                                name="rkb-max-date"
                                                id="rkb-max-date"
                                                min="1"
                                                max="31"
                                                value={rkbMaxDate || ''}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    if (val === '') {
                                                        setRkbMaxDate(0);
                                                        return;
                                                    }
                                                    let num = parseInt(val, 10);
                                                    if (!isNaN(num)) {
                                                        if (num > 31) num = 31;
                                                        setRkbMaxDate(num);
                                                    }
                                                }}
                                                onBlur={() => {
                                                    if (rkbMaxDate < 1 || isNaN(rkbMaxDate)) {
                                                        setRkbMaxDate(1);
                                                    }
                                                }}
                                                className="app-input block w-full min-w-0 flex-1 rounded-none rounded-r-md px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-600 sm:text-sm sm:leading-6"
                                                placeholder="5"
                                            />
                                        </div>
                                        <p className="mt-2 text-sm text-gray-500 dark:text-slate-400">
                                            Secara otomatis disetel ke tanggal {rkbMaxDate || 5} setiap bulannya. Diluar tanggal ini, Tombol Tambah/Edit RKB tidak bisa diakses.
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end pt-4 border-t border-slate-100 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={handleSave}
                                disabled={isSaving}
                                className="inline-flex justify-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SystemSettingsPage;
