import React, { useEffect, useState } from 'react';
import { FileEdit, Save, CheckCircle2, AlertCircle } from 'lucide-react';

interface AdminPageEditorProps {
  adminToken: string;
  onAuthError: () => void;
  onSaved?: () => void;
}

export const AdminPageEditor: React.FC<AdminPageEditorProps> = ({ adminToken, onAuthError, onSaved }) => {
  const [settingsObj, setSettingsObj] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        'hero_headline',
        'hero_subtext',
        'about_text',
        'media_handler_name',
        'whatsapp_number',
        'whatsapp_link',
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
      if (!res.ok) throw new Error(data.error || 'Failed to save page editor changes');

      setSuccess(true);
      onSaved?.();
      setTimeout(() => setSuccess(false), 3000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="text-center py-12 text-gray-500">Loading Page Editor...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white p-6 rounded-2xl shadow border border-gray-200 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Public Page Editor</h1>
          <p className="text-xs text-gray-500">
            Edit public website hero text, about section, WhatsApp enquiry contact, and announcements instantly.
          </p>
        </div>
        <div className="w-10 h-10 bg-amber-100 text-amber-800 rounded-xl flex items-center justify-center">
          <FileEdit className="w-5 h-5" />
        </div>
      </div>

      {success && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center space-x-3 text-emerald-800 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <span>Page changes published successfully and reflected on the public website.</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center space-x-3 text-red-700 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white rounded-2xl shadow border border-gray-200 p-6 sm:p-8 space-y-6">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-emerald-950 border-b pb-2">Hero Section Content</h3>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Hero Headline
            </label>
            <input
              type="text"
              value={settingsObj.hero_headline || ''}
              onChange={(e) => handleChange('hero_headline', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-semibold"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Hero Supporting Text
            </label>
            <textarea
              rows={2}
              value={settingsObj.hero_subtext || ''}
              onChange={(e) => handleChange('hero_subtext', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
              required
            />
          </div>
        </div>

        <div className="space-y-4 pt-4">
          <h3 className="text-lg font-bold text-emerald-950 border-b pb-2">About Section</h3>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              About Text
            </label>
            <textarea
              rows={3}
              value={settingsObj.about_text || ''}
              onChange={(e) => handleChange('about_text', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
              required
            />
          </div>
        </div>

        <div className="space-y-4 pt-4">
          <h3 className="text-lg font-bold text-emerald-950 border-b pb-2">WhatsApp Enquiry Contact</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                WhatsApp Number
              </label>
              <input
                type="text"
                value={settingsObj.whatsapp_number || ''}
                onChange={(e) => handleChange('whatsapp_number', e.target.value)}
                placeholder="+234 913 196 5021"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-mono font-bold"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              WhatsApp Button Link (https://wa.me/...)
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
        </div>

        <div className="space-y-4 pt-4">
          <h3 className="text-lg font-bold text-emerald-950 border-b pb-2">Announcement Banner</h3>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
              Announcement Text
            </label>
            <input
              type="text"
              value={settingsObj.announcement_banner || ''}
              onChange={(e) => handleChange('announcement_banner', e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
            />
          </div>
        </div>

        <div className="pt-6 border-t border-gray-100 flex justify-end space-x-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-8 py-3 rounded-xl shadow-lg transition-all text-sm disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Publishing Changes...' : 'Publish Changes to Public Site'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
