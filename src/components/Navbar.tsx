import React, { useState } from 'react';
import { KeyRound, Menu, X, ShieldCheck, Heart, Sparkles, PhoneCall } from 'lucide-react';

interface NavbarProps {
  currentView: string;
  setCurrentView: (view: string) => void;
  onOpenCodeModal: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentView, setCurrentView, onOpenCodeModal }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { id: 'home', label: 'Home' },
    { id: 'about', label: 'About' },
    { id: 'how-it-works', label: 'How It Works' },
    { id: 'contact', label: 'Contact' },
  ];

  return (
    <header className="sticky top-0 z-50 bg-emerald-950/95 backdrop-blur-md text-white shadow-xl border-b border-emerald-800/50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          
          {/* Logo & Brand */}
          <div className="flex items-center space-x-3 cursor-pointer" onClick={() => setCurrentView('home')}>
            <div className="w-12 h-12 rounded-full bg-white p-1 shadow-md flex items-center justify-center overflow-hidden border-2 border-amber-400">
              <img 
                src="/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg" 
                alt="PMC'26 Logo" 
                className="w-full h-full object-cover rounded-full"
              />
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="font-extrabold text-lg sm:text-xl tracking-tight text-amber-300">PMC’26</span>
                <span className="text-xs bg-emerald-800 text-emerald-200 px-2 py-0.5 rounded-full font-medium">Digital Greetings</span>
              </div>
              <p className="text-xs text-emerald-300 hidden sm:block">PMC’26 Digital Greetings Platform</p>
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center space-x-1 lg:space-x-2">
            {[
              { id: 'home', label: 'Home' },
              { id: 'about', label: 'About' },
              { id: 'how-it-works', label: 'How It Works' },
              { id: 'contact', label: 'Contact' },
            ].map((link) => (
              <button
                key={link.id}
                onClick={() => setCurrentView(link.id)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all ${
                  currentView === link.id
                    ? 'bg-emerald-900 text-amber-300 shadow-inner border border-emerald-700/60'
                    : 'text-emerald-100 hover:bg-emerald-900/60 hover:text-white'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Action Buttons */}
          <div className="hidden lg:flex items-center space-x-3">
            <button
              onClick={onOpenCodeModal}
              className="flex items-center space-x-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-emerald-950 font-bold px-4 py-2.5 rounded-xl shadow-lg transition-all transform hover:scale-105"
            >
              <KeyRound className="w-4 h-4" />
              <span>I Have an Access Code</span>
            </button>
            <button
              onClick={() => setCurrentView('admin-login')}
              className="text-xs text-emerald-300 hover:text-white px-2.5 py-1.5 rounded-lg border border-emerald-800 hover:border-emerald-600 transition-colors flex items-center space-x-1"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          </div>

          {/* Mobile menu button */}
          <div className="flex items-center space-x-2 lg:hidden">
            <button
              onClick={onOpenCodeModal}
              className="bg-amber-500 hover:bg-amber-600 text-emerald-950 font-bold text-xs px-3 py-2 rounded-lg shadow flex items-center space-x-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Access Code</span>
            </button>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-900 focus:outline-none"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-emerald-950 border-t border-emerald-900 px-4 pt-2 pb-4 space-y-2">
          {navLinks.map((link) => (
            <button
              key={link.id}
              onClick={() => {
                setCurrentView(link.id);
                setMobileMenuOpen(false);
              }}
              className={`block w-full text-left px-4 py-2.5 rounded-lg text-base font-medium ${
                currentView === link.id
                  ? 'bg-emerald-900 text-amber-300 font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-900/50'
              }`}
            >
              {link.label}
            </button>
          ))}
          <div className="pt-2 border-t border-emerald-900 flex flex-col space-y-2">
            <button
              onClick={() => {
                onOpenCodeModal();
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center justify-center space-x-2 bg-amber-500 text-emerald-950 font-bold px-4 py-3 rounded-xl shadow"
            >
              <KeyRound className="w-4 h-4" />
              <span>I Have an Access Code</span>
            </button>
            <button
              onClick={() => {
                setCurrentView('admin-login');
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center justify-center space-x-2 text-emerald-300 hover:text-white py-2 border border-emerald-800 rounded-lg text-sm"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Administrator Portal</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
