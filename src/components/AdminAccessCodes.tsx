import React, { useEffect, useState, useCallback } from 'react';
import { KeyRound, Copy, Check, Download, Search, Filter, Ban, Send, X, AlertCircle } from 'lucide-react';
import { AccessCode, GeneratedCodeItem } from '../types';

interface AdminAccessCodesProps {
  adminUser: any;
  adminToken: string;
  onAuthError: () => void;
}

export const AdminAccessCodes: React.FC<AdminAccessCodesProps> = ({ adminToken, onAuthError }) => {
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [showResultModal, setShowResultModal] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AccessCode | null>(null);

  const [generatedItems, setGeneratedItems] = useState<GeneratedCodeItem[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedHintId, setCopiedHintId] = useState<string | null>(null);

  const [codeCount, setCodeCount] = useState('1');
  const [label, setLabel] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [generating, setGenerating] = useState(false);

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4000);
  };

  const fetchCodes = useCallback(() => {
    fetch('/api/admin/access-codes', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onAuthError();
          return null;
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load access codes');
        return data;
      })
      .then((data) => {
        if (Array.isArray(data)) setCodes(data);
      })
      .catch((err) => showToast('error', err.message))
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  useEffect(() => {
    fetchCodes();
  }, [fetchCodes]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(codeCount, 10);
    if (isNaN(num) || num < 1 || num > 100) {
      showToast('error', 'Please enter a number of codes between 1 and 100.');
      return;
    }

    if (!expiresAt) {
      showToast('error', 'Please select a valid expiry date and time.');
      return;
    }

    const expiryDate = new Date(expiresAt);
    if (isNaN(expiryDate.getTime()) || expiryDate.getTime() <= Date.now()) {
      showToast('error', 'Expiry date and time must be in the future.');
      return;
    }

    setGenerating(true);
    try {
      const payload: Record<string, any> = {
        count: num,
        expires_at: expiryDate.toISOString(),
      };
      if (label.trim()) payload.label = label.trim();

      const res = await fetch('/api/admin/access-codes/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        onAuthError();
        return;
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate access codes');

      setGeneratedItems(data.items || (data.codes || []).map((c: string, i: number) => ({
        id: String(i),
        code: c,
        code_prefix_hint: c,
        status: 'generated',
        generated_at: new Date().toISOString(),
        expires_at: expiresAt || null,
        customer_name: label.trim() || null,
      })));

      setShowGenerateModal(false);
      setShowResultModal(true);
      setCodeCount('1');
      setLabel('');
      setExpiresAt('');
      fetchCodes();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setGenerating(false);
    }
  };

  const handleIssue = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/access-codes/${id}/issue`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAuthError();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to mark code as issued');
      showToast('success', 'Access code marked as issued.');
      fetchCodes();
    } catch (err: any) {
      showToast('error', err.message);
    }
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    try {
      const res = await fetch(`/api/admin/access-codes/${revokeTarget.id}/revoke`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAuthError();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to revoke code');
      showToast('success', `Access code ${revokeTarget.code_prefix_hint} revoked.`);
      setRevokeTarget(null);
      fetchCodes();
    } catch (err: any) {
      showToast('error', err.message);
      setRevokeTarget(null);
    }
  };

  const handleCopySingle = (codeStr: string, idx: number) => {
    navigator.clipboard.writeText(codeStr);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleCopyAllGenerated = () => {
    const text = generatedItems.map((item) => item.code).join('\n');
    navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2500);
  };

  const handleCopyHint = (hint: string, id: string) => {
    navigator.clipboard.writeText(hint);
    setCopiedHintId(id);
    setTimeout(() => setCopiedHintId(null), 1800);
  };

  const downloadCsv = (filename: string, headers: string[], rows: (string | number)[][]) => {
    const escapeCell = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportGeneratedCsv = () => {
    downloadCsv(
      `pmc26_generated_codes_${new Date().toISOString().split('T')[0]}.csv`,
      ['Access Code', 'Label', 'Status', 'Generated At', 'Expiry Date & Time (UTC)'],
      generatedItems.map((item) => [
        item.code,
        item.customer_name || '',
        'unused',
        item.generated_at,
        item.expires_at || '',
      ])
    );
  };

  const handleExportTableCsv = () => {
    downloadCsv(
      `pmc26_access_codes_report_${new Date().toISOString().split('T')[0]}.csv`,
      ['Code Hint', 'Label', 'Status', 'Redemption Status', 'Generated By', 'Generation Date', 'Expiry Date & Time (UTC)', 'Redeemed At'],
      filteredCodes.map((c) => [
        c.code_prefix_hint,
        c.customer_name || '',
        c.status,
        c.status === 'redeemed' ? 'Redeemed' : c.status === 'revoked' ? 'Revoked' : c.status === 'expired' ? 'Expired' : 'Unused',
        c.generated_by,
        c.generated_at,
        c.expires_at || '',
        c.redeemed_at || '',
      ])
    );
  };

  const filteredCodes = codes.filter((c) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      c.code_prefix_hint.toLowerCase().includes(q) ||
      (c.customer_name || '').toLowerCase().includes(q) ||
      (c.generated_by || '').toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'unused' && (c.status === 'generated' || c.status === 'issued')) ||
      c.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const getStatusBadge = (status: AccessCode['status']) => {
    if (status === 'redeemed') return { cls: 'bg-indigo-100 text-indigo-800', label: 'REDEEMED' };
    if (status === 'issued') return { cls: 'bg-emerald-100 text-emerald-800', label: 'ISSUED (UNUSED)' };
    if (status === 'generated') return { cls: 'bg-amber-100 text-amber-800', label: 'UNUSED' };
    if (status === 'expired') return { cls: 'bg-gray-200 text-gray-700', label: 'EXPIRED' };
    return { cls: 'bg-red-100 text-red-800', label: 'REVOKED' };
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl shadow border border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Access Codes Management</h1>
          <p className="text-xs text-gray-500">
            Generate unique single-use access codes directly, export batches, track redemption status, and revoke unused codes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportTableCsv}
            disabled={filteredCodes.length === 0}
            className="inline-flex items-center space-x-2 bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold px-4 py-2.5 rounded-xl transition-colors text-sm disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => setShowGenerateModal(true)}
            className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-4 py-2.5 rounded-xl shadow transition-colors text-sm"
          >
            <KeyRound className="w-4 h-4" />
            <span>Generate Access Codes</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm flex items-center space-x-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="bg-white p-4 rounded-2xl shadow border border-gray-200 flex flex-col sm:flex-row gap-4 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search code hint, label, creator..."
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
            <option value="unused">Unused (Generated & Issued)</option>
            <option value="generated">Generated</option>
            <option value="issued">Issued</option>
            <option value="redeemed">Redeemed</option>
            <option value="expired">Expired</option>
            <option value="revoked">Revoked</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl shadow border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading access codes...</div>
        ) : filteredCodes.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No access codes found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-emerald-950 text-emerald-100 text-xs uppercase tracking-wider">
                  <th className="p-4">Code Hint</th>
                  <th className="p-4">Label / Note</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Generated</th>
                  <th className="p-4">Expiry</th>
                  <th className="p-4">Redemption</th>
                  <th className="p-4">Created By</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-sm text-gray-700">
                {filteredCodes.map((c) => {
                  const badge = getStatusBadge(c.status);
                  return (
                    <tr key={c.id} className="hover:bg-gray-50">
                      <td className="p-4">
                        <div className="flex items-center space-x-2">
                          <span className="font-mono font-bold text-emerald-950">{c.code_prefix_hint}</span>
                          <button
                            onClick={() => handleCopyHint(c.code_prefix_hint, c.id)}
                            title="Copy code hint"
                            className="text-gray-400 hover:text-emerald-700"
                          >
                            {copiedHintId === c.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                      <td className="p-4 text-xs text-gray-600">{c.customer_name || '—'}</td>
                      <td className="p-4">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="p-4 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(c.generated_at).toLocaleDateString()}
                      </td>
                      <td className="p-4 text-xs text-gray-500 whitespace-nowrap">
                        {c.expires_at ? (
                          <span className={c.is_expired ? 'text-red-600 font-semibold' : ''}>
                            {new Date(c.expires_at).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-red-600 font-semibold">Missing (Expired)</span>
                        )}
                      </td>
                      <td className="p-4 text-xs text-gray-500 whitespace-nowrap">
                        {c.redeemed_at ? new Date(c.redeemed_at).toLocaleString() : 'Not redeemed'}
                      </td>
                      <td className="p-4 text-xs text-gray-500">{c.generated_by}</td>
                      <td className="p-4 text-right space-x-2 whitespace-nowrap">
                        {c.status === 'generated' && (
                          <button
                            onClick={() => handleIssue(c.id)}
                            className="inline-flex items-center space-x-1 bg-emerald-800 hover:bg-emerald-900 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow"
                          >
                            <Send className="w-3 h-3" />
                            <span>Mark Issued</span>
                          </button>
                        )}
                        {['generated', 'issued'].includes(c.status) && (
                          <button
                            onClick={() => setRevokeTarget(c)}
                            className="inline-flex items-center space-x-1 bg-red-700 hover:bg-red-800 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Direct Generate Modal */}
      {showGenerateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-emerald-950/80 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold text-emerald-950">Generate Access Codes</h3>
              <button onClick={() => setShowGenerateModal(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Number of Codes to Generate <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={codeCount}
                  onChange={(e) => setCodeCount(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
                  required
                />
                <p className="mt-1 text-xs text-gray-500">Enter 1 for a single code or up to 100 codes per batch.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Label / Batch Note (Optional)
                </label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Opening Day Batch or Recipient Name"
                  maxLength={120}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Expiry Date & Time <span className="text-red-500">*</span>
                </label>
                <input
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
                  required
                />
                <p className="mt-1 text-xs text-gray-500">
                  Required. Stored in UTC and strictly enforced by the server.
                </p>
              </div>

              <div className="pt-4 flex justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setShowGenerateModal(false)}
                  className="px-4 py-2.5 border border-gray-300 text-gray-700 font-semibold rounded-xl text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generating}
                  className="bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-6 py-2.5 rounded-xl text-sm shadow disabled:opacity-50"
                >
                  {generating ? 'Generating...' : 'Generate Access Codes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Generation Result Modal (Display full raw codes once) */}
      {showResultModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-emerald-950/80 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 sm:p-8 space-y-5">
            <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl text-amber-900 text-xs space-y-1">
              <p className="font-bold">Save These Access Codes Now</p>
              <p>For security, complete access codes are stored as cryptographic hashes and cannot be viewed again after closing this window.</p>
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-emerald-950">
                Generated Access Codes ({generatedItems.length})
              </h3>
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleCopyAllGenerated}
                  className="inline-flex items-center space-x-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 px-3 py-1.5 rounded-lg text-xs font-semibold"
                >
                  {copiedAll ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedAll ? 'Copied All' : 'Copy All'}</span>
                </button>
                <button
                  onClick={handleExportGeneratedCsv}
                  className="inline-flex items-center space-x-1 bg-amber-100 hover:bg-amber-200 text-amber-900 px-3 py-1.5 rounded-lg text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {generatedItems.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="flex items-center justify-between p-3 bg-gray-50 border border-gray-200 rounded-xl"
                >
                  <div>
                    <span className="font-mono font-bold text-emerald-950 text-base block">{item.code}</span>
                    {item.expires_at && (
                      <span className="text-[11px] text-gray-500">
                        Expires: {new Date(item.expires_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => handleCopySingle(item.code, idx)}
                    className="inline-flex items-center space-x-1 bg-emerald-800 text-amber-300 px-3 py-1.5 rounded-lg text-xs font-semibold shadow"
                  >
                    {copiedIndex === idx ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedIndex === idx ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShowResultModal(false)}
                className="bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-6 py-2.5 rounded-xl text-sm shadow"
              >
                Done & Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revoke Confirmation Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-emerald-950/80 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-5">
            <h3 className="text-lg font-bold text-emerald-950">Revoke Access Code?</h3>
            <p className="text-sm text-gray-600">
              Are you sure you want to revoke <span className="font-mono font-bold text-emerald-950">{revokeTarget.code_prefix_hint}</span>? Once revoked, it cannot be used to submit a greeting.
            </p>
            <div className="flex justify-end space-x-3">
              <button
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 border border-gray-300 text-gray-700 font-semibold rounded-xl text-sm"
              >
                Cancel
              </button>
              <button
                onClick={confirmRevoke}
                className="bg-red-700 hover:bg-red-800 text-white font-bold px-5 py-2 rounded-xl text-sm shadow"
              >
                Confirm Revoke
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
