import React, { useEffect, useState, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { PublicHome } from './components/PublicHome';
import { AccessCodeModal } from './components/AccessCodeModal';
import { GreetingFormView } from './components/GreetingFormView';
import { GreetingPreviewView } from './components/GreetingPreviewView';
import { SubmissionSuccessView } from './components/SubmissionSuccessView';
import { AdminLogin } from './components/AdminLogin';
import { AdminLayout } from './components/AdminLayout';
import { AdminDashboardHome } from './components/AdminDashboardHome';
import { AdminMediaWorkspace } from './components/AdminMediaWorkspace';
import { AdminPackages } from './components/AdminPackages';
import { AdminAccessCodes } from './components/AdminAccessCodes';
import { AdminGreetings } from './components/AdminGreetings';
import { AdminAdmins } from './components/AdminAdmins';
import { AdminSettings } from './components/AdminSettings';
import { AdminPageEditor } from './components/AdminPageEditor';
import { AdminActivityLogs } from './components/AdminActivityLogs';

export default function App() {
  const [currentView, setCurrentView] = useState('home');
  const [isCodeModalOpen, setIsCodeModalOpen] = useState(false);
  const [sessionData, setSessionData] = useState<any>(null);
  const [greetingData, setGreetingData] = useState<any>(null);
  const [adminUser, setAdminUser] = useState<any>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [currentAdminTab, setCurrentAdminTab] = useState('overview');
  const [settings, setSettings] = useState<Record<string, string>>({});

  const refreshPublicSettings = useCallback(() => {
    fetch('/api/public/settings')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok) {
          const detail = contentType.includes('application/json')
            ? (await res.json().catch(() => ({})))?.error || res.statusText
            : await res.text().catch(() => res.statusText);
          throw new Error(`HTTP ${res.status}: ${String(detail).trim() || 'Request failed'}`);
        }
        if (!contentType.includes('application/json')) {
          throw new Error(
            `Expected JSON response from /api/public/settings, received ${contentType || 'unknown content type'}`
          );
        }
        return res.json();
      })
      .then((data) => {
        if (data && typeof data === 'object' && !data.error) setSettings(data);
      })
      .catch((err) => console.error('Failed to load settings:', err));
  }, []);

  useEffect(() => {
    refreshPublicSettings();
  }, [refreshPublicSettings]);

  const handleAccessCodeVerified = (verifiedData: any) => {
    setSessionData(verifiedData);
    setCurrentView('greeting-form');
  };

  const handleAdminLoginSuccess = (admin: any, token: string) => {
    setAdminUser(admin);
    setAdminToken(token);
    setCurrentView('admin-dashboard');
    if (admin.role === 'admin') {
      setCurrentAdminTab('media');
    } else {
      setCurrentAdminTab('overview');
    }
  };

  const handleAuthExpired = useCallback(() => {
    setAdminUser(null);
    setAdminToken(null);
    setCurrentView('admin-login');
  }, []);

  const handleAdminLogout = async () => {
    if (adminToken) {
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      } catch {
        // Ignore network errors during logout cleanup
      }
    }
    setAdminUser(null);
    setAdminToken(null);
    setCurrentView('home');
  };

  if (currentView === 'admin-login') {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <AdminLogin onLoginSuccess={handleAdminLoginSuccess} onReturnHome={() => setCurrentView('home')} />
      </div>
    );
  }

  if (currentView === 'admin-dashboard' && adminUser && adminToken) {
    const activeTab =
      currentAdminTab === 'administrators' && adminUser.role !== 'super_admin'
        ? 'media'
        : currentAdminTab;

    return (
      <AdminLayout
        adminUser={adminUser}
        currentAdminTab={activeTab}
        setCurrentAdminTab={setCurrentAdminTab}
        onLogout={handleAdminLogout}
      >
        {activeTab === 'overview' && (
          <AdminDashboardHome adminToken={adminToken} onAuthError={handleAuthExpired} />
        )}
        {activeTab === 'media' && (
          <AdminMediaWorkspace
            setCurrentAdminTab={setCurrentAdminTab}
            adminUser={adminUser}
            adminToken={adminToken}
            onAuthError={handleAuthExpired}
          />
        )}
        {activeTab === 'codes' && (
          <AdminAccessCodes
            adminUser={adminUser}
            adminToken={adminToken}
            onAuthError={handleAuthExpired}
          />
        )}
        {activeTab === 'greetings' && (
          <AdminGreetings adminToken={adminToken} onAuthError={handleAuthExpired} />
        )}
        {activeTab === 'page-editor' && (
          <AdminPageEditor
            adminToken={adminToken}
            onAuthError={handleAuthExpired}
            onSaved={refreshPublicSettings}
          />
        )}
        {activeTab === 'packages' && (
          <AdminPackages adminToken={adminToken} onAuthError={handleAuthExpired} />
        )}
        {activeTab === 'administrators' && adminUser.role === 'super_admin' && (
          <AdminAdmins
            adminUser={adminUser}
            adminToken={adminToken}
            onAuthError={handleAuthExpired}
          />
        )}
        {activeTab === 'settings' && (
          <AdminSettings
            adminUser={adminUser}
            adminToken={adminToken}
            onAuthError={handleAuthExpired}
            onSaved={refreshPublicSettings}
          />
        )}
        {activeTab === 'logs' && (
          <AdminActivityLogs adminToken={adminToken} onAuthError={handleAuthExpired} />
        )}
      </AdminLayout>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Navbar
        currentView={currentView}
        setCurrentView={(v) => {
          if (v === 'about' || v === 'how-it-works' || v === 'contact') {
            setCurrentView('home');
            setTimeout(() => {
              const el = document.getElementById(v);
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }, 100);
          } else {
            setCurrentView(v);
          }
        }}
        onOpenCodeModal={() => setIsCodeModalOpen(true)}
      />

      <main className="flex-1">
        {currentView === 'home' && (
          <PublicHome
            onOpenCodeModal={() => setIsCodeModalOpen(true)}
            settings={settings}
          />
        )}

        {currentView === 'greeting-form' && sessionData && (
          <GreetingFormView
            sessionData={sessionData}
            onPreview={(formData) => {
              setGreetingData(formData);
              setCurrentView('greeting-preview');
            }}
            onCancel={() => {
              setSessionData(null);
              setGreetingData(null);
              setCurrentView('home');
            }}
          />
        )}

        {currentView === 'greeting-preview' && sessionData && greetingData && (
          <GreetingPreviewView
            sessionData={sessionData}
            greetingData={greetingData}
            onBack={() => setCurrentView('greeting-form')}
            onSuccess={() => {
              setSessionData(null);
              setGreetingData(null);
              setCurrentView('submission-success');
            }}
          />
        )}

        {currentView === 'submission-success' && (
          <SubmissionSuccessView onReturnHome={() => setCurrentView('home')} />
        )}
      </main>

      <Footer settings={settings} setCurrentView={setCurrentView} />

      <AccessCodeModal
        isOpen={isCodeModalOpen}
        onClose={() => setIsCodeModalOpen(false)}
        onVerified={handleAccessCodeVerified}
      />
    </div>
  );
}
