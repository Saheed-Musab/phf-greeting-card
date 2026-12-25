import React, { useEffect, useState } from 'react';
import { Save, CheckCircle2, Database, AlertCircle } from 'lucide-react';

interface AdminSettingsProps {
  adminUser: any;
  adminToken: string;
  onAuthError: () => void;
  onSaved?: () => void;
}

export const AdminSettings: React.FC<AdminSettingsProps> = ({ adminUser, adminToken, onAuthError, onSaved }) => {
  const [settingsObj, setSettingsObj] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const isSuperAdmin = adminUser?.role === 'super_admin';

  useEffect(() => {
    fetch('/api/admin/settings', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onAuthError();
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (Array.isArray(data)) {
          const obj: Record<string, string> = {};
          data.forEach((s) => {
            obj[s.setting_key] = s.setting_value;
          });
          setSettingsObj(obj);
        }
      })
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  const handleChange = (key: string, val: string) => {
    setSettingsObj({ ...settingsObj, [key]: val });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccess(false);
    setError(null);

    try {
      const keys = [
        'media_handler_name',
        'whatsapp_number',
        'whatsapp_link',
        'support_email',
        'greetings_enabled',
        'max_message_length',
        'announcement_banner',
      ];
      const payload = keys.map((key) => ({
        setting_key: key,
        setting_value: settingsObj[key] ?? '',
      }));

      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ settings: payload }),
      });

      if (res.status === 401) {
        onAuthError();
        return;
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update settings');

      setSuccess(true);
      onSaved?.();
      setTimeout(() => setSuccess(false), 3000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAuthError();
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to download backup');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const ext = (res.headers.get('content-type') || '').includes('json') ? 'json' : 'db';
      const fallbackName = `pmc26_backup_${new Date().toISOString().split('T')[0]}.${ext}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', match ? match[1] : fallbackName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDownloadingBackup(false);
    }
  };

  if (loading) {
    return <div className="text-center py-12 text-gray-500">Loading settings...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white p-6 rounded-2xl shadow border border-gray-200">
        <h1 className="text-2xl font-bold text-emerald-950">Platform Settings</h1>
        <p className="text-xs text-gray-500">
          Configure customer enquiry channels, greeting submission controls, and announcements for PMC’26 Digital Greetings.
        </p>
      </div>

      {success && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center space-x-3 text-emerald-800 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <span>Platform settings updated successfully and applied to the public website.</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center space-x-3 text-red-700 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white rounded-2xl shadow border border-gray-200 p-6 sm:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Media Handler Name
            </label>
            <input
              type="text"
              value={settingsObj.media_handler_name || ''}
              onChange={(e) => handleChange('media_handler_name', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              WhatsApp Enquiry Number
            </label>
            <input
              type="text"
              value={settingsObj.whatsapp_number || ''}
              onChange={(e) => handleChange('whatsapp_number', e.target.value)}
              placeholder="+234 913 196 5021"
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-mono"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              WhatsApp Enquiry Link
            </label>
            <input
              type="url"
              value={settingsObj.whatsapp_link || ''}
              onChange={(e) => handleChange('whatsapp_link', e.target.value)}
              placeholder="https://wa.me/2349131965021"
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-mono"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Support Email
            </label>
            <input
              type="email"
              value={settingsObj.support_email || ''}
              onChange={(e) => handleChange('support_email', e.target.value)}
              placeholder="support@pmc26.org"
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Greeting Submissions
            </label>
            <select
              value={settingsObj.greetings_enabled === 'false' ? 'false' : 'true'}
              onChange={(e) => handleChange('greetings_enabled', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
            >
              <option value="true">Open — Accepting Access Codes</option>
              <option value="false">Paused — Temporarily Closed</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Maximum Message Length (Characters)
            </label>
            <input
              type="number"
              min="50"
              max="2000"
              value={settingsObj.max_message_length || '500'}
              onChange={(e) => handleChange('max_message_length', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
            Public Announcement Banner
          </label>
          <textarea
            rows={2}
            value={settingsObj.announcement_banner || ''}
            onChange={(e) => handleChange('announcement_banner', e.target.value)}
            className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
          />
        </div>

        <div className="pt-4 border-t border-gray-100 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-8 py-3 rounded-xl shadow transition-colors text-sm disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </form>

      {/* Super Admin Backup Section */}
      {isSuperAdmin && (
        <div className="bg-white rounded-2xl shadow border border-gray-200 p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-emerald-950 flex items-center space-x-2">
              <Database className="w-5 h-5 text-emerald-700" />
              <span>Database Backup</span>
            </h2>
            <p className="text-xs text-gray-500">
              Download a consistent snapshot of all greeting records, hashed access codes, administrators, and settings.
            </p>
          </div>
          <button
            onClick={handleDownloadBackup}
            disabled={downloadingBackup}
            className="bg-emerald-800 hover:bg-emerald-900 text-white font-bold px-5 py-2.5 rounded-xl text-sm shadow shrink-0 disabled:opacity-50"
          >
            {downloadingBackup ? 'Preparing...' : 'Download Backup'}
          </button>
        </div>
      )}
    </div>
  );
};
