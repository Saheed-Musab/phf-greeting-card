import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Filter,
  Eye,
  Download,
  Printer,
  X,
  FileDown,
  ChevronLeft,
  ChevronRight,
  Calendar,
  CheckSquare,
  Square,
  AlertTriangle,
  CheckCircle2,
  LayoutGrid,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Greeting } from '../types';

interface AdminGreetingsProps {
  adminToken: string;
  onAuthError: () => void;
}

interface StorageMeta {
  engine: 'postgres' | 'sqlite';
  persistent: boolean;
}

const PAGE_SIZE = 15;

export const AdminGreetings: React.FC<AdminGreetingsProps> = ({ adminToken, onAuthError }) => {
  const [greetings, setGreetings] = useState<Greeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [storageMeta, setStorageMeta] = useState<StorageMeta | null>(null);

  // Selection & Detail Modal
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedGreeting, setSelectedGreeting] = useState<Greeting | null>(null);

  // PDF Export Modal
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportMode, setExportMode] = useState<'all' | 'selected'>('all');
  const [exportLayout, setExportLayout] = useState<2 | 4>(2);
  const [exportDateFrom, setExportDateFrom] = useState('');
  const [exportDateTo, setExportDateTo] = useState('');
  const [previewCounts, setPreviewCounts] = useState<{ totalCount: number; pageCount: number } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchGreetings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        paginated: 'true',
        page: String(page),
        pageSize: String(PAGE_SIZE),
        status: statusFilter,
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await fetch(`/api/admin/greetings?${params.toString()}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAuthError();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load greetings from the database.');

      if (Array.isArray(data)) {
        setGreetings(data);
        setTotal(data.length);
        setTotalPages(1);
      } else {
        setGreetings(Array.isArray(data.items) ? data.items : []);
        setTotal(Number(data.total || 0));
        setTotalPages(Math.max(1, Number(data.totalPages || 1)));
        if (data.storage) setStorageMeta(data.storage);
      }
    } catch (err: any) {
      setError(err.message || 'Unable to reach the greetings database.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onAuthError, page, statusFilter, debouncedSearch, dateFrom, dateTo]);

  useEffect(() => {
    fetchGreetings();
  }, [fetchGreetings]);

  // Fetch accurate total/page count from backend whenever export modal options change
  useEffect(() => {
    if (!isExportModalOpen) return;
    let cancelled = false;
    const loadPreview = async () => {
      setPreviewLoading(true);
      setExportError(null);
      try {
        const res = await fetch('/api/admin/greetings/export-preview', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            mode: exportMode,
            layout: exportLayout,
            selectedIds: exportMode === 'selected' ? Array.from(selectedIds) : undefined,
            dateFrom: exportDateFrom || undefined,
            dateTo: exportDateTo || undefined,
            status: exportMode === 'all' ? statusFilter : 'all',
            search: exportMode === 'all' && debouncedSearch ? debouncedSearch : undefined,
          }),
        });
        if (res.status === 401) {
          onAuthError();
          return;
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to calculate export count.');
        if (!cancelled) {
          setPreviewCounts({
            totalCount: Number(data.totalCount || 0),
            pageCount: Number(data.pageCount || 0),
          });
        }
      } catch (err: any) {
        if (!cancelled) {
          setPreviewCounts(null);
          setExportError(err.message || 'Unable to load export preview.');
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };
    loadPreview();
    return () => {
      cancelled = true;
    };
  }, [
    isExportModalOpen,
    exportMode,
    exportLayout,
    exportDateFrom,
    exportDateTo,
    selectedIds,
    statusFilter,
    debouncedSearch,
    adminToken,
    onAuthError,
  ]);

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

  const handleExportCSV = async () => {
    try {
      setError(null);
      const params = new URLSearchParams({ status: statusFilter });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      const res = await fetch(`/api/admin/greetings?${params.toString()}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAuthError();
        return;
      }
      const rowsData = await res.json();
      if (!res.ok || !Array.isArray(rowsData)) {
        throw new Error(rowsData?.error || 'Failed to fetch greetings for CSV export.');
      }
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
      const rows = rowsData.map((g: Greeting) => [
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

      const csvContent = [headers.map(escapeCell).join(','), ...rows.map((e: string[]) => e.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `pmc26_greetings_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message || 'CSV export failed.');
    }
  };

  const openExportModal = (mode: 'all' | 'selected') => {
    setExportMode(mode);
    setExportDateFrom(mode === 'all' ? dateFrom : '');
    setExportDateTo(mode === 'all' ? dateTo : '');
    setExportError(null);
    setExportProgress(null);
    setIsExportModalOpen(true);
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    setExportError(null);
    setSuccessNotice(null);
    setExportProgress('Retrieving greetings from permanent database...');
    try {
      const res = await fetch('/api/admin/greetings/export-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          mode: exportMode,
          layout: exportLayout,
          selectedIds: exportMode === 'selected' ? Array.from(selectedIds) : undefined,
          dateFrom: exportDateFrom || undefined,
          dateTo: exportDateTo || undefined,
          status: exportMode === 'all' ? statusFilter : 'all',
          search: exportMode === 'all' && debouncedSearch ? debouncedSearch : undefined,
        }),
      });

      if (res.status === 401) {
        onAuthError();
        return;
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `PDF export failed (HTTP ${res.status}).`);
      }

      setExportProgress('Formatting and downloading PDF document...');
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const fallbackName =
        exportMode === 'selected'
          ? `PMC26_Selected_Greetings_${new Date().toISOString().split('T')[0]}.pdf`
          : `PMC26_All_Greetings_${new Date().toISOString().split('T')[0]}.pdf`;
      const filename = match ? match[1] : fallbackName;
      const exportedCount = res.headers.get('x-exported-count') || String(previewCounts?.totalCount || 0);
      const exportedPages = res.headers.get('x-exported-pages') || String(previewCounts?.pageCount || 1);

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setIsExportModalOpen(false);
      setSuccessNotice(`Downloaded ${filename} (${exportedCount} greeting cards across ${exportedPages} A4 page(s)).`);
      setTimeout(() => setSuccessNotice(null), 6000);
    } catch (err: any) {
      setExportError(err.message || 'Failed to generate PDF greeting cards.');
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOnPageSelected = greetings.length > 0 && greetings.every((g) => selectedIds.has(g.id));
  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        greetings.forEach((g) => next.delete(g.id));
      } else {
        greetings.forEach((g) => next.add(g.id));
      }
      return next;
    });
  };

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const getStatusClass = (status: Greeting['status']) => {
    if (status === 'processed') return 'bg-indigo-100 text-indigo-800';
    if (status === 'approved') return 'bg-teal-100 text-teal-800';
    if (status === 'reviewed') return 'bg-emerald-100 text-emerald-800';
    return 'bg-amber-100 text-amber-800';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-white p-6 rounded-2xl shadow border border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Greeting Inbox & Management</h1>
          <p className="text-xs text-gray-500">
            View, search, filter, and download submitted PMC’26 greetings as print-ready PDF greeting cards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <button
            onClick={() => openExportModal('all')}
            disabled={total === 0}
            className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-4 py-2.5 rounded-xl shadow transition-colors text-sm disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>Download All Greetings (PDF)</span>
          </button>
          <button
            onClick={() => openExportModal('selected')}
            disabled={selectedIds.size === 0}
            className="inline-flex items-center space-x-2 bg-amber-100 hover:bg-amber-200 text-emerald-950 font-semibold px-4 py-2.5 rounded-xl border border-amber-300 transition-colors text-sm disabled:opacity-50"
          >
            <CheckSquare className="w-4 h-4" />
            <span>Download Selected Greetings (PDF){selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}</span>
          </button>
          <button
            onClick={handleExportCSV}
            disabled={total === 0}
            className="inline-flex items-center space-x-2 bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold px-3.5 py-2.5 rounded-xl text-xs transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {storageMeta && !storageMeta.persistent && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong className="font-semibold">Temporary storage active:</strong> Set <code>DATABASE_URL</code> in your
            deployment environment variables to your Supabase PostgreSQL connection string so submitted greetings are
            permanently stored across serverless restarts.
          </div>
        </div>
      )}

      {successNotice && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-sm flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
          <span>{successNotice}</span>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            onClick={fetchGreetings}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white border border-red-200 px-3 py-1.5 rounded-lg hover:bg-red-50 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white p-4 rounded-2xl shadow border border-gray-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="relative md:col-span-5">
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

        <div className="flex items-center space-x-2 md:col-span-3">
          <Filter className="w-4 h-4 text-gray-400 shrink-0" />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          >
            <option value="all">All Statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="approved">Approved</option>
            <option value="processed">Processed</option>
          </select>
        </div>

        <div className="flex items-center gap-2 md:col-span-4">
          <Calendar className="w-4 h-4 text-gray-400 shrink-0 hidden sm:block" />
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Filter from date"
            className="w-full px-2.5 py-2.5 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-emerald-600"
          />
          <span className="text-gray-400 text-xs">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Filter to date"
            className="w-full px-2.5 py-2.5 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      {/* Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs text-emerald-950">
          <span className="font-semibold">{selectedIds.size} greeting(s) selected for PDF export.</span>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="text-emerald-800 hover:underline font-semibold"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl shadow border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="text-center py-12 text-gray-500 flex flex-col items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-700" />
            <span className="text-sm">Loading greeting inbox...</span>
          </div>
        ) : greetings.length === 0 ? (
          <div className="text-center py-14 px-4 text-gray-500 space-y-1">
            <p className="font-semibold text-gray-700">No greetings found.</p>
            <p className="text-xs">
              {debouncedSearch || statusFilter !== 'all' || dateFrom || dateTo
                ? 'Try clearing your search or filter criteria.'
                : 'Submitted greetings will appear here automatically and persist permanently in the database.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-emerald-950 text-emerald-100 text-xs uppercase tracking-wider">
                  <th className="p-4 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectPage}
                      aria-label={allOnPageSelected ? 'Deselect all on page' : 'Select all on page'}
                      className="text-amber-300 hover:text-white"
                    >
                      {allOnPageSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                    </button>
                  </th>
                  <th className="p-4">Sender</th>
                  <th className="p-4">Recipient</th>
                  <th className="p-4">Message Preview</th>
                  <th className="p-4">Submitted</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-sm text-gray-700">
                {greetings.map((g) => {
                  const isChecked = selectedIds.has(g.id);
                  return (
                    <tr key={g.id} className={isChecked ? 'bg-amber-50/50' : 'hover:bg-gray-50'}>
                      <td className="p-4">
                        <button
                          type="button"
                          onClick={() => toggleSelectRow(g.id)}
                          aria-label={`Select greeting from ${g.sender_name}`}
                          className={isChecked ? 'text-emerald-800' : 'text-gray-400 hover:text-gray-600'}
                        >
                          {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                        </button>
                      </td>
                      <td className="p-4 font-semibold text-emerald-950">
                        <div>{g.sender_name}</div>
                        {g.sender_group && <div className="text-xs text-gray-500 font-normal">{g.sender_group}</div>}
                      </td>
                      <td className="p-4 font-semibold text-emerald-950">
                        <div>{g.recipient_name}</div>
                        {g.recipient_group && <div className="text-xs text-gray-500 font-normal">{g.recipient_group}</div>}
                      </td>
                      <td className="p-4 max-w-xs truncate text-gray-600 font-serif italic">"{g.greeting_message}"</td>
                      <td className="p-4 text-xs text-gray-500 whitespace-nowrap">{formatDate(g.submitted_at)}</td>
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {!loading && total > 0 && (
          <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-600">
            <span>
              Showing <strong className="text-emerald-950">{(page - 1) * PAGE_SIZE + 1}</strong>–
              <strong className="text-emerald-950">{Math.min(page * PAGE_SIZE, total)}</strong> of{' '}
              <strong className="text-emerald-950">{total}</strong> greeting(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 font-semibold"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="font-semibold text-emerald-950 px-1">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 font-semibold"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* PDF Export Modal */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-emerald-950/80 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 sm:p-7 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-emerald-950">Download Greetings as PDF</h3>
                <p className="text-xs text-gray-500">
                  Generates print-ready A4 greeting cards styled in PMC’26 emerald, ivory, and gold.
                </p>
              </div>
              <button
                onClick={() => !exporting && setIsExportModalOpen(false)}
                className="text-gray-400 hover:text-gray-600"
                disabled={exporting}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Export Mode */}
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">Export Scope</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setExportMode('all')}
                  disabled={exporting}
                  className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors ${
                    exportMode === 'all'
                      ? 'bg-emerald-900 text-amber-300 border-emerald-900'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <div className="font-bold">All Greetings</div>
                  <div className={exportMode === 'all' ? 'text-emerald-200 font-normal' : 'text-gray-500 font-normal'}>
                    Every matching record
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setExportMode('selected')}
                  disabled={exporting || selectedIds.size === 0}
                  className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors disabled:opacity-40 ${
                    exportMode === 'selected'
                      ? 'bg-emerald-900 text-amber-300 border-emerald-900'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <div className="font-bold">Selected Only ({selectedIds.size})</div>
                  <div className={exportMode === 'selected' ? 'text-emerald-200 font-normal' : 'text-gray-500 font-normal'}>
                    Checked cards only
                  </div>
                </button>
              </div>
            </div>

            {/* Date Range */}
            {exportMode === 'all' && (
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                  Date Range (Optional)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="date"
                    value={exportDateFrom}
                    onChange={(e) => setExportDateFrom(e.target.value)}
                    disabled={exporting}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs"
                  />
                  <input
                    type="date"
                    value={exportDateTo}
                    onChange={(e) => setExportDateTo(e.target.value)}
                    disabled={exporting}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Layout Selector */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                <LayoutGrid className="w-3.5 h-3.5 text-emerald-700" />
                <span>Card Layout (A4 Portrait)</span>
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setExportLayout(2)}
                  disabled={exporting}
                  className={`p-3 rounded-xl border text-left text-xs transition-colors ${
                    exportLayout === 2
                      ? 'bg-amber-50 border-amber-500 text-emerald-950 font-semibold'
                      : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <div className="font-bold">2 Cards per Page</div>
                  <div className="text-gray-500 font-normal">Spacious keepsake layout</div>
                </button>
                <button
                  type="button"
                  onClick={() => setExportLayout(4)}
                  disabled={exporting}
                  className={`p-3 rounded-xl border text-left text-xs transition-colors ${
                    exportLayout === 4
                      ? 'bg-amber-50 border-amber-500 text-emerald-950 font-semibold'
                      : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <div className="font-bold">4 Cards per Page</div>
                  <div className="text-gray-500 font-normal">Compact 2×2 print grid</div>
                </button>
              </div>
            </div>

            {/* Summary */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 grid grid-cols-2 gap-4 text-center">
              <div>
                <div className="text-xs font-semibold text-emerald-800 uppercase">Greetings</div>
                <div className="text-2xl font-extrabold text-emerald-950">
                  {previewLoading ? '...' : previewCounts?.totalCount ?? 0}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-emerald-800 uppercase">PDF Pages</div>
                <div className="text-2xl font-extrabold text-emerald-950">
                  {previewLoading ? '...' : previewCounts?.pageCount ?? 0}
                </div>
              </div>
            </div>

            {exportProgress && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-amber-600 shrink-0" />
                <span>{exportProgress}</span>
              </div>
            )}

            {exportError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">{exportError}</div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                disabled={exporting}
                className="px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exporting || previewLoading || !previewCounts || previewCounts.totalCount === 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-900 hover:bg-emerald-950 text-amber-300 text-sm font-bold shadow disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                <span>{exporting ? 'Generating PDF...' : 'Generate & Download PDF'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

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

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setSelectedIds(new Set([selectedGreeting.id]));
                    setSelectedGreeting(null);
                    openExportModal('selected');
                  }}
                  className="inline-flex items-center space-x-1.5 bg-emerald-900 hover:bg-emerald-950 text-amber-300 px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  <FileDown className="w-4 h-4" />
                  <span>PDF Card</span>
                </button>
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
        </div>
      )}
    </div>
  );
};
