import React, { useEffect, useState, useCallback } from 'react';
import { Search, Filter, Eye, Download, Printer, X } from 'lucide-react';
import { Greeting } from '../types';

interface AdminGreetingsProps {
  adminToken: string;
  onAuthError: () => void;
}

export const AdminGreetings: React.FC<AdminGreetingsProps> = ({ adminToken, onAuthError }) => {
  const [greetings, setGreetings] = useState<Greeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedGreeting, setSelectedGreeting] = useState<Greeting | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchGreetings = useCallback(() => {
    fetch('/api/admin/greetings', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onAuthError();
          return null;
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load greetings');
        return data;
      })
      .then((data) => {
        if (Array.isArray(data)) setGreetings(data);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  useEffect(() => {
    fetchGreetings();
  }, [fetchGreetings]);

  const handleUpdateStatus = async (id: string, status: 'new' | 'reviewed' | 'approved' | 'processed') => {
    try {
      setError(null);
      const res = await fetch(`/api/admin/greetings/${id}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status }),
      });
      if (res.status === 401) {
        onAuthError();
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update status');
      }
      fetchGreetings();
      if (selectedGreeting && selectedGreeting.id === id) {
        setSelectedGreeting({ ...selectedGreeting, status });
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleExportCSV = () => {
    const escapeCell = (v: string | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'ID',
      'Sender Name',
      'Sender Group',
      'Recipient Name',
      'Recipient Group',
      'Message',
      'Access Code Hint',
      'Status',
      'Submitted At',
    ];
    const rows = filteredGreetings.map((g) => [
      escapeCell(g.id),
      escapeCell(g.sender_name),
      escapeCell(g.sender_group),
      escapeCell(g.recipient_name),
      escapeCell(g.recipient_group),
      escapeCell(g.greeting_message),
      escapeCell(g.code_prefix_hint),
      escapeCell(g.status),
      escapeCell(g.submitted_at),
    ]);

    const csvContent = [headers.map(escapeCell).join(','), ...rows.map((e) => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `pmc26_greetings_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filteredGreetings = greetings.filter((g) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      g.sender_name.toLowerCase().includes(q) ||
      g.recipient_name.toLowerCase().includes(q) ||
      g.greeting_message.toLowerCase().includes(q) ||
      (g.code_prefix_hint || '').toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || g.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const getStatusClass = (status: Greeting['status']) => {
    if (status === 'processed') return 'bg-indigo-100 text-indigo-800';
    if (status === 'approved') return 'bg-teal-100 text-teal-800';
    if (status === 'reviewed') return 'bg-emerald-100 text-emerald-800';
    return 'bg-amber-100 text-amber-800';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl shadow border border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Greeting Inbox & Management</h1>
          <p className="text-xs text-gray-500">View, review, approve, print, and export submitted digital greeting cards.</p>
        </div>
        <button
          onClick={handleExportCSV}
          disabled={filteredGreetings.length === 0}
          className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-4 py-2.5 rounded-xl shadow transition-colors text-sm disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          <span>Export CSV Report</span>
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">{error}</div>
      )}

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl shadow border border-gray-200 flex flex-col sm:flex-row gap-4 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search sender, recipient, message..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          />
        </div>

        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <Filter className="w-4 h-4 text-gray-400 shrink-0" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          >
            <option value="all">All Statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="approved">Approved</option>
            <option value="processed">Processed</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl shadow border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading greeting inbox...</div>
        ) : filteredGreetings.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No greetings found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-emerald-950 text-emerald-100 text-xs uppercase tracking-wider">
                  <th className="p-4">Sender</th>
                  <th className="p-4">Recipient</th>
                  <th className="p-4">Message Preview</th>
                  <th className="p-4">Code Hint</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-sm text-gray-700">
                {filteredGreetings.map((g) => (
                  <tr key={g.id} className="hover:bg-gray-50">
                    <td className="p-4 font-semibold text-emerald-950">
                      <div>{g.sender_name}</div>
                      {g.sender_group && <div className="text-xs text-gray-500">{g.sender_group}</div>}
                    </td>
                    <td className="p-4 font-semibold text-emerald-950">
                      <div>{g.recipient_name}</div>
                      {g.recipient_group && <div className="text-xs text-gray-500">{g.recipient_group}</div>}
                    </td>
                    <td className="p-4 max-w-xs truncate text-gray-600 font-serif italic">"{g.greeting_message}"</td>
                    <td className="p-4 text-xs font-mono text-gray-500">{g.code_prefix_hint || '—'}</td>
                    <td className="p-4">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${getStatusClass(g.status)}`}>
                        {g.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="p-4 text-right">
                      <button
                        onClick={() => setSelectedGreeting(g)}
                        className="inline-flex items-center space-x-1 bg-emerald-800 hover:bg-emerald-900 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Greeting Detail Modal */}
      {selectedGreeting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-emerald-950/80 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between border-b pb-4">
              <h3 className="text-xl font-bold text-emerald-950">Greeting Card Details</h3>
              <button
                onClick={() => setSelectedGreeting(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-gray-50 p-4 rounded-2xl text-sm">
              <div>
                <span className="text-xs font-bold text-gray-400 uppercase block">Sender:</span>
                <span className="font-bold text-emerald-950">{selectedGreeting.sender_name}</span>
                {selectedGreeting.sender_group && (
                  <span className="block text-xs text-gray-500">{selectedGreeting.sender_group}</span>
                )}
              </div>
              <div>
                <span className="text-xs font-bold text-gray-400 uppercase block">Recipient:</span>
                <span className="font-bold text-emerald-950">{selectedGreeting.recipient_name}</span>
                {selectedGreeting.recipient_group && (
                  <span className="block text-xs text-gray-500">{selectedGreeting.recipient_group}</span>
                )}
              </div>
            </div>

            <div className="bg-gradient-to-br from-emerald-900 to-emerald-950 text-white p-6 rounded-2xl shadow-inner border border-amber-400">
              <p className="font-serif italic text-base leading-relaxed whitespace-pre-wrap">
                "{selectedGreeting.greeting_message}"
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center space-x-2">
                <span className="text-xs text-gray-500">Status:</span>
                <select
                  value={selectedGreeting.status}
                  onChange={(e: any) => handleUpdateStatus(selectedGreeting.id, e.target.value)}
                  className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
                >
                  <option value="new">New</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="approved">Approved</option>
                  <option value="processed">Processed</option>
                </select>
              </div>

              <button
                onClick={() => window.print()}
                className="inline-flex items-center space-x-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 px-4 py-2 rounded-xl text-xs font-semibold"
              >
                <Printer className="w-4 h-4" />
                <span>Print Card</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
