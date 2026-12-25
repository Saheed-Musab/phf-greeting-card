import React, { useEffect, useState } from 'react';
import { ActivityLog } from '../types';

interface AdminActivityLogsProps {
  adminToken: string;
  onAuthError: () => void;
}

export const AdminActivityLogs: React.FC<AdminActivityLogsProps> = ({ adminToken, onAuthError }) => {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/activity-logs', {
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
        if (Array.isArray(data)) setLogs(data);
      })
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-6 rounded-2xl shadow border border-gray-200">
        <h1 className="text-2xl font-bold text-emerald-950">Activity Logs & Audit Trail</h1>
        <p className="text-xs text-gray-500">
          Chronological audit log of administrative actions, access-code lifecycle events, and greeting submissions.
        </p>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl shadow border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading activity logs...</div>
        ) : logs.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No activity logs recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-emerald-950 text-emerald-100 text-xs uppercase tracking-wider">
                  <th className="p-4">Action</th>
                  <th className="p-4">Actor</th>
                  <th className="p-4">Entity Type</th>
                  <th className="p-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-sm text-gray-700">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-gray-50">
                    <td className="p-4 font-bold text-emerald-950 font-mono text-xs">{l.action}</td>
                    <td className="p-4 font-semibold">{l.actor_name}</td>
                    <td className="p-4 text-xs text-gray-600">{l.entity_type}</td>
                    <td className="p-4 text-xs text-gray-500">{new Date(l.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
