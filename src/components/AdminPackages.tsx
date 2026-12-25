import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Edit2, CheckCircle2, AlertCircle } from 'lucide-react';
import { CardPackage } from '../types';

interface AdminPackagesProps {
  adminToken: string;
  onAuthError: () => void;
}

export const AdminPackages: React.FC<AdminPackagesProps> = ({ adminToken, onAuthError }) => {
  const [packages, setPackages] = useState<CardPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPkg, setEditingPkg] = useState<CardPackage | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [featuresText, setFeaturesText] = useState('');
  const [submissionLimit, setSubmissionLimit] = useState('1');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  const fetchPackages = useCallback(() => {
    fetch('/api/admin/packages', {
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
        if (Array.isArray(data)) setPackages(data);
      })
      .finally(() => setLoading(false));
  }, [adminToken, onAuthError]);

  useEffect(() => {
    fetchPackages();
  }, [fetchPackages]);

  const handleOpenCreate = () => {
    setEditingPkg(null);
    setName('');
    setDescription('');
    setFeaturesText('Personalised Digital Greeting\nOfficial PMC’26 Stamp\nMedia Department Delivery');
    setSubmissionLimit('1');
    setStatus('active');
    setError(null);
    setShowModal(true);
  };

  const handleOpenEdit = (pkg: CardPackage) => {
    setEditingPkg(pkg);
    setName(pkg.name);
    setDescription(pkg.description);
    setFeaturesText((pkg.features || []).join('\n'));
    setSubmissionLimit(String(pkg.submission_limit || 1));
    setStatus(pkg.status);
    setError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const features = featuresText.split('\n').map((f) => f.trim()).filter(Boolean);

    const payload = {
      name: name.trim(),
      description: description.trim(),
      features,
      submission_limit: parseInt(submissionLimit, 10) || 1,
      status,
    };

    try {
      const url = editingPkg ? `/api/admin/packages/${editingPkg.id}` : '/api/admin/packages';
      const method = editingPkg ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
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
      if (!res.ok) throw new Error(data.error || 'Failed to save card template');

      setShowModal(false);
      fetchPackages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl shadow border border-gray-200">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Greeting Card Packages</h1>
          <p className="text-xs text-gray-500">Organise digital greeting card presentation templates and highlights.</p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-4 py-2.5 rounded-xl shadow transition-colors text-sm"
        >
          <Plus className="w-4 h-4" />
          <span>Add Card Template</span>
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center space-x-2 text-red-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Grid */}
      {loading ? (
        <div className="text-center py-12 text-gray-500">Loading card templates...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {packages.map((pkg) => (
            <div
              key={pkg.id}
              className="bg-white rounded-2xl shadow border border-gray-200 p-6 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      pkg.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {pkg.status.toUpperCase()}
                  </span>
                </div>

                <h3 className="text-lg font-bold text-emerald-950">{pkg.name}</h3>
                <p className="text-xs text-gray-500">{pkg.description}</p>

                <ul className="space-y-1.5 text-xs text-gray-600 pt-2 border-t border-gray-100">
                  {(pkg.features || []).map((f, idx) => (
                    <li key={idx} className="flex items-center space-x-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-gray-100 flex justify-end">
                <button
                  onClick={() => handleOpenEdit(pkg)}
                  className="inline-flex items-center space-x-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold px-4 py-2 rounded-xl text-xs transition-colors"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Template</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-emerald-950/80 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 sm:p-8 space-y-6">
            <h3 className="text-xl font-bold text-emerald-950">
              {editingPkg ? 'Edit Card Template' : 'Create Card Template'}
            </h3>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Template Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Classic Digital Greeting"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short description of this greeting presentation"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Highlights (One per line)
                </label>
                <textarea
                  rows={3}
                  value={featuresText}
                  onChange={(e) => setFeaturesText(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-1">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e: any) => setStatus(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div className="pt-4 flex justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 border border-gray-300 text-gray-700 font-semibold rounded-xl text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-emerald-900 hover:bg-emerald-950 text-amber-300 font-bold px-6 py-2.5 rounded-xl text-sm shadow"
                >
                  Save Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
