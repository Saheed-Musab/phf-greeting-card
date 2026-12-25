import React, { useState } from 'react';
import {
  LayoutDashboard,
  Gift,
  KeyRound,
  MessageSquareText,
  Settings,
  Users,
  History,
  LogOut,
  Menu,
  X,
  ShieldCheck,
  FileEdit,
  FolderKanban,
} from 'lucide-react';

interface AdminLayoutProps {
  adminUser: any;
  currentAdminTab: string;
  setCurrentAdminTab: (tab: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  adminUser,
  currentAdminTab,
  setCurrentAdminTab,
  onLogout,
  children,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isSuperAdmin = adminUser?.role === 'super_admin';

  const menuItems = [
    { id: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard, show: true },
    { id: 'media', label: 'Media Workspace', icon: FolderKanban, show: true },
    { id: 'codes', label: 'Access Codes', icon: KeyRound, show: true },
    { id: 'greetings', label: 'Greeting Inbox', icon: MessageSquareText, show: true },
    { id: 'page-editor', label: 'Page Editor', icon: FileEdit, show: true },
    { id: 'packages', label: 'Card Packages', icon: Gift, show: true },
    { id: 'administrators', label: 'Administrators', icon: Users, show: isSuperAdmin },
    { id: 'settings', label: 'Platform Settings', icon: Settings, show: true },
    { id: 'logs', label: 'Activity Logs', icon: History, show: true },
  ].filter((item) => item.show);

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <div className="lg:hidden bg-emerald-950 text-white p-4 flex items-center justify-between shadow-md">
        <div className="flex items-center space-x-2">
          <ShieldCheck className="w-6 h-6 text-amber-400" />
          <span className="font-bold text-base">PMC’26 Admin</span>
        </div>
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="p-2 rounded-lg bg-emerald-900 text-emerald-200"
        >
          {sidebarOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Sidebar */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-40 w-64 bg-emerald-950 text-emerald-100 flex flex-col border-r border-emerald-900 transition-transform duration-300 transform
          lg:translate-x-0 lg:static lg:min-h-screen
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Top Logo Area */}
        <div className="p-6 border-b border-emerald-900 flex items-center space-x-3">
          <div className="w-10 h-10 rounded-full bg-white p-1 flex items-center justify-center border border-amber-400 overflow-hidden shadow">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg"
              alt="PMC Logo"
              className="w-full h-full object-cover rounded-full"
            />
          </div>
          <div>
            <h2 className="font-bold text-amber-300 text-sm">PMC’26 Admin</h2>
            <p className="text-xs text-emerald-400">Media Department</p>
          </div>
        </div>

        {/* User Badge */}
        <div className="px-6 py-4 bg-emerald-900/50 border-b border-emerald-900/80">
          <p className="text-xs text-emerald-300">Signed in as:</p>
          <p className="text-sm font-bold text-white truncate">{adminUser?.full_name}</p>
          <span className="inline-block mt-1 text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded uppercase font-semibold border border-amber-400/30">
            {isSuperAdmin ? 'Super Admin' : 'Media Admin'}
          </span>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentAdminTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setCurrentAdminTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-amber-500 text-emerald-950 font-bold shadow-md'
                    : 'text-emerald-200 hover:bg-emerald-900 hover:text-white'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-emerald-950' : 'text-amber-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Logout */}
        <div className="p-4 border-t border-emerald-900">
          <button
            onClick={onLogout}
            className="w-full flex items-center justify-center space-x-2 bg-red-900/40 hover:bg-red-900 text-red-200 font-semibold px-4 py-3 rounded-xl border border-red-800/60 transition-colors text-sm"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-8 lg:p-10">{children}</main>
    </div>
  );
};
