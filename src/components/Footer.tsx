import React from 'react';
import { Heart, ShieldCheck, Mail, Phone, MapPin, Sparkles } from 'lucide-react';

interface FooterProps {
  settings: Record<string, string>;
  setCurrentView: (view: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ settings, setCurrentView }) => {
  return (
    <footer className="bg-emerald-950 text-emerald-100 border-t border-emerald-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mb-12">
          
          {/* Col 1: About */}
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-full bg-white p-1 flex items-center justify-center overflow-hidden border border-amber-400">
                <img 
                  src="/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg" 
                  alt="PMC Logo" 
                  className="w-full h-full object-cover rounded-full"
                />
              </div>
              <span className="font-bold text-lg text-amber-300">PMC’26 Digital Greetings</span>
            </div>
            <p className="text-sm text-emerald-300 leading-relaxed">
              An official digital greeting platform for sharing thoughtful messages and memorable moments at PMC’26.
            </p>
          </div>

          {/* Col 2: Quick Links */}
          <div className="space-y-3">
            <h3 className="text-amber-300 font-semibold text-sm uppercase tracking-wider">Quick Navigation</h3>
            <ul className="space-y-2 text-sm">
              <li><button onClick={() => setCurrentView('home')} className="hover:text-amber-300 transition-colors">Home</button></li>
              <li><button onClick={() => setCurrentView('about')} className="hover:text-amber-300 transition-colors">About</button></li>
              <li><button onClick={() => setCurrentView('how-it-works')} className="hover:text-amber-300 transition-colors">How It Works</button></li>
              <li><button onClick={() => setCurrentView('contact')} className="hover:text-amber-300 transition-colors">Contact</button></li>
            </ul>
          </div>

          {/* Col 3: Contact & Support */}
          <div className="space-y-3">
            <h3 className="text-amber-300 font-semibold text-sm uppercase tracking-wider">Media Department</h3>
            <div className="space-y-2.5 text-sm text-emerald-300">
              <div className="flex items-start space-x-2">
                <MapPin className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>PMC’26 Official Camp Grounds, Nigeria</span>
              </div>
              <div className="flex items-center space-x-2">
                <Phone className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{settings.whatsapp_number || '+234 913 196 5021'}</span>
              </div>
              <div className="flex items-center space-x-2">
                <Mail className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{settings.support_email || 'media@pmc26.org'}</span>
              </div>
            </div>
          </div>

          {/* Col 4: Administrator Access */}
          <div className="space-y-3">
            <h3 className="text-amber-300 font-semibold text-sm uppercase tracking-wider">Administration</h3>
            <p className="text-xs text-emerald-300">
              Authorized Media Department personnel can log into the secure dashboard to generate access codes and manage greetings.
            </p>
            <button
              onClick={() => setCurrentView('admin-login')}
              className="inline-flex items-center space-x-2 bg-emerald-900 hover:bg-emerald-800 text-amber-300 border border-emerald-700 px-4 py-2 rounded-lg text-xs font-semibold transition-colors shadow"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Admin Dashboard Login</span>
            </button>
          </div>

        </div>

        <div className="pt-8 border-t border-emerald-900 flex flex-col sm:flex-row items-center justify-between text-xs text-emerald-400 space-y-4 sm:space-y-0">
          <p>© 2026 PMC’26 Digital Greetings. All rights reserved.</p>
          <div className="flex space-x-6">
            <span className="cursor-pointer hover:text-white" onClick={() => setCurrentView('home')}>Privacy Notice</span>
            <span className="cursor-pointer hover:text-white" onClick={() => setCurrentView('home')}>Terms & Conditions</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
