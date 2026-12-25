import React, { useEffect, useState } from 'react';
import { KeyRound, MessageSquareText, FileEdit, ShieldCheck, ArrowRight } from 'lucide-react';

interface AdminMediaWorkspaceProps {
  setCurrentAdminTab: (tab: string) => void;
  adminUser: any;
  adminToken: string;
  onAuthError: () => void;
}

export const AdminMediaWorkspace: React.FC<AdminMediaWorkspaceProps> = ({
  setCurrentAdminTab,
  adminUser,
  adminToken,
  onAuthError,
}) => {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/stats', {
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
        if (data && !data.error) setStats(data);
      })
      .catch((err) => console.error('Failed to load stats:', err))
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  if (loading) {
    return <div className="text-center py-12 text-gray-500">Loading Media Workspace...</div>;
  }

  const c = stats?.codes || {};
  const g = stats?.greetings || {};

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="bg-gradient-to-r from-emerald-900 to-emerald-950 text-white p-8 rounded-3xl shadow-xl border border-emerald-800 space-y-3">
        <div className="inline-flex items-center space-x-2 bg-emerald-800 text-amber-300 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider">
          <ShieldCheck className="w-4 h-4" />
          <span>Dedicated Media Workspace</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold">Welcome, {adminUser?.full_name || 'Media Admin'}</h1>
        <p className="text-emerald-300 text-sm max-w-2xl">
          Generate single or bulk access codes directly, monitor greeting submissions, and keep the PMC’26 public website up to date.
        </p>
      </div>

      {/* Quick Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-200 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-12 h-12 bg-amber-100 text-amber-800 rounded-2xl flex items-center justify-center">
              <KeyRound className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-emerald-950">Direct Access Codes</h3>
            <p className="text-xs text-gray-500">
              Generate one or multiple unique access codes instantly, copy or export them, and revoke unused codes anytime.
            </p>
            <div className="pt-2 text-sm font-semibold text-emerald-900">
              {c.unused_count || 0} Unused · {c.redeemed_count || 0} Redeemed
            </div>
          </div>
          <button
            onClick={() => setCurrentAdminTab('codes')}
            className="w-full flex items-center justify-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold py-3 rounded-xl text-sm transition-colors shadow"
          >
            <span>Generate Access Codes</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-200 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-12 h-12 bg-indigo-100 text-indigo-800 rounded-2xl flex items-center justify-center">
              <MessageSquareText className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-emerald-950">Greeting Inbox</h3>
            <p className="text-xs text-gray-500">
              Review, approve, export, and print submitted digital greeting cards from campers and supporters.
            </p>
            <div className="pt-2 text-sm font-semibold text-emerald-900">
              {g.new_count || 0} New · {g.total_count || 0} Total
            </div>
          </div>
          <button
            onClick={() => setCurrentAdminTab('greetings')}
            className="w-full flex items-center justify-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold py-3 rounded-xl text-sm transition-colors shadow"
          >
            <span>Open Greeting Inbox</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-xl border border-gray-200 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-800 rounded-2xl flex items-center justify-center">
              <FileEdit className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-emerald-950">Page Editor</h3>
            <p className="text-xs text-gray-500">
              Update the public website headline, about copy, WhatsApp enquiry contact, and announcement banner.
            </p>
            <div className="pt-2 text-sm font-semibold text-emerald-900">Live Public Content</div>
          </div>
          <button
            onClick={() => setCurrentAdminTab('page-editor')}
            className="w-full flex items-center justify-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold py-3 rounded-xl text-sm transition-colors shadow"
          >
            <span>Edit Public Page</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Operational Workflow Reminder */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 sm:p-8 space-y-3">
        <h4 className="font-bold text-emerald-950 text-base">Media Department Operational Workflow</h4>
        <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-emerald-900">
          <li>Open the <strong>Access Codes</strong> tab and generate one or multiple unique codes directly.</li>
          <li>Copy or export the newly generated codes and distribute them through your authorised channel.</li>
          <li>Track unused, issued, redeemed, expired, and revoked codes in real time, and revoke unused codes if needed.</li>
          <li>Open the <strong>Greeting Inbox</strong> to review, approve, print, and export submitted greetings.</li>
        </ol>
      </div>
    </div>
  );
};
