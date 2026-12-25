import React, { useEffect, useState } from 'react';
import { KeyRound, MessageSquareText, CheckCircle2, Clock, Ban, ShieldCheck, AlertTriangle } from 'lucide-react';

interface AdminDashboardHomeProps {
  adminToken: string;
  onAuthError: () => void;
}

export const AdminDashboardHome: React.FC<AdminDashboardHomeProps> = ({ adminToken, onAuthError }) => {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/stats', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onAuthError();
          return null;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Failed to load dashboard statistics');
        }
        return res.json();
      })
      .then((data) => {
        if (data) setStats(data);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  if (loading) {
    return <div className="text-center py-12 text-gray-500">Loading dashboard statistics...</div>;
  }

  if (error) {
    return <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">{error}</div>;
  }

  const c = stats?.codes || {};
  const g = stats?.greetings || {};

  return (
    <div className="space-y-8">
      {/* Welcome banner */}
      <div className="bg-gradient-to-r from-emerald-900 to-emerald-950 text-white p-8 rounded-3xl shadow-xl border border-emerald-800">
        <h1 className="text-2xl sm:text-3xl font-extrabold mb-2">PMC’26 Admin Dashboard</h1>
        <p className="text-emerald-300 text-sm max-w-2xl">
          Generate single-use digital access codes directly, monitor redemption status, and manage personalised greeting submissions for the Media Department.
        </p>
      </div>

      {/* Primary Stats Grid — Access Codes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-2xl shadow border border-gray-200 space-y-1.5">
          <div className="flex items-center justify-between text-emerald-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Total Codes</span>
            <KeyRound className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black text-emerald-950">{c.total_count || 0}</div>
          <div className="text-xs text-gray-500">Generated all time</div>
        </div>

        <div className="bg-white p-5 rounded-2xl shadow border border-gray-200 space-y-1.5">
          <div className="flex items-center justify-between text-emerald-600">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Unused Codes</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black text-emerald-700">{c.unused_count || 0}</div>
          <div className="text-xs text-gray-500">
            {c.generated_count || 0} ready, {c.issued_count || 0} issued
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl shadow border border-gray-200 space-y-1.5">
          <div className="flex items-center justify-between text-indigo-600">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Redeemed Codes</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black text-indigo-900">{c.redeemed_count || 0}</div>
          <div className="text-xs text-gray-500">Single-use completed</div>
        </div>

        <div className="bg-white p-5 rounded-2xl shadow border border-gray-200 space-y-1.5">
          <div className="flex items-center justify-between text-amber-600">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Expired Codes</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black text-amber-600">{c.expired_count || 0}</div>
          <div className="text-xs text-gray-500">Past expiry date</div>
        </div>

        <div className="bg-white p-5 rounded-2xl shadow border border-gray-200 space-y-1.5">
          <div className="flex items-center justify-between text-red-600">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Revoked Codes</span>
            <Ban className="w-4 h-4" />
          </div>
          <div className="text-3xl font-black text-red-700">{c.revoked_count || 0}</div>
          <div className="text-xs text-gray-500">Manually deactivated</div>
        </div>
      </div>

      {/* Greeting Submission Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl shadow border border-gray-200 flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Total Greetings Submitted</span>
            <div className="text-4xl font-black text-emerald-950">{g.total_count || 0}</div>
            <p className="text-xs text-gray-500">
              {g.reviewed_count || 0} reviewed · {g.approved_count || 0} approved · {g.processed_count || 0} processed
            </p>
          </div>
          <div className="w-14 h-14 bg-emerald-100 text-emerald-800 rounded-2xl flex items-center justify-center">
            <MessageSquareText className="w-7 h-7" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow border border-gray-200 flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-500">New Greetings Awaiting Review</span>
            <div className="text-4xl font-black text-amber-600">{g.new_count || 0}</div>
            <p className="text-xs text-gray-500">Ready for review in the Greeting Inbox</p>
          </div>
          <div className="w-14 h-14 bg-amber-100 text-amber-700 rounded-2xl flex items-center justify-center">
            <AlertTriangle className="w-7 h-7" />
          </div>
        </div>
      </div>

      {/* Security & Operational Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-white p-6 rounded-2xl shadow border border-gray-200 space-y-4">
          <h3 className="text-lg font-bold text-emerald-950 border-b pb-3">Code & Greeting Status Summary</h3>
          <div className="space-y-3 text-sm text-gray-600">
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <span className="font-medium text-gray-800">Available Unused Codes</span>
              <span className="bg-emerald-100 text-emerald-800 font-bold px-3 py-1 rounded-full text-xs">
                {c.unused_count || 0} Unused
              </span>
            </div>
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <span className="font-medium text-gray-800">Redeemed Codes</span>
              <span className="bg-indigo-100 text-indigo-800 font-bold px-3 py-1 rounded-full text-xs">
                {c.redeemed_count || 0} Redeemed
              </span>
            </div>
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
              <span className="font-medium text-gray-800">Greetings Awaiting Review</span>
              <span className="bg-amber-100 text-amber-800 font-bold px-3 py-1 rounded-full text-xs">
                {g.new_count || 0} New
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow border border-gray-200 space-y-4">
          <h3 className="text-lg font-bold text-emerald-950 border-b pb-3">Security & Integrity Safeguards</h3>
          <ul className="space-y-3 text-xs sm:text-sm text-gray-600">
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>Single-use code redemption is enforced atomically at the database level.</span>
            </li>
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>Access codes are stored exclusively as cryptographic SHA-256 hashes.</span>
            </li>
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>Failed greeting submissions roll back safely without consuming the access code.</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
