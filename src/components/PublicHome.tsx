import React from 'react';
import { Sparkles, KeyRound, ArrowRight, Phone, MessageSquare, MapPin, CheckCircle2 } from 'lucide-react';
import { ManualPaymentSection } from './ManualPaymentSection';

interface PublicHomeProps {
  onOpenCodeModal: () => void;
  settings: Record<string, string>;
}

export const PublicHome: React.FC<PublicHomeProps> = ({ onOpenCodeModal, settings }) => {
  const whatsappNumber = settings.whatsapp_number || '+234 913 196 5021';
  const whatsappLink = settings.whatsapp_link || 'https://wa.me/2349131965021';
  const handlerName = settings.media_handler_name || 'PMC’26 Media Handler';
  const announcement = settings.announcement_banner?.trim();

  return (
    <div className="space-y-16 pb-20">
      {announcement && (
        <div className="bg-amber-500 text-emerald-950 text-center text-xs sm:text-sm font-semibold py-2.5 px-4">
          {announcement}
        </div>
      )}

      {/* Hero Section */}
      <section className="relative bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-950 text-white overflow-hidden py-20 lg:py-28 border-b border-emerald-800">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(245,158,11,0.15),transparent_50%)]"></div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            
            <div className="lg:col-span-7 space-y-6 text-center lg:text-left">
              <div className="inline-flex items-center space-x-2 bg-emerald-900/90 border border-emerald-700 px-4 py-1.5 rounded-full text-xs sm:text-sm text-amber-300 shadow-inner">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span className="font-semibold">PMC’26 DIGITAL GREETINGS</span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight">
                {settings.hero_headline || 'Make Someone’s PMC’26 Experience More Memorable.'}
              </h1>

              <p className="text-base sm:text-lg text-emerald-100 max-w-2xl mx-auto lg:mx-0 font-normal leading-relaxed">
                {settings.hero_subtext || 'Create and share a personalised digital greeting with someone special during PMC’26.'}
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4 pt-4">
                <button
                  onClick={onOpenCodeModal}
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-amber-500 hover:bg-amber-600 text-emerald-950 font-extrabold px-8 py-4 rounded-2xl shadow-xl transition-all transform hover:scale-105 text-base"
                >
                  <KeyRound className="w-5 h-5" />
                  <span>Create a Greeting</span>
                </button>

                <a
                  href="#manual-payment"
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-amber-600 hover:bg-amber-700 text-white font-extrabold px-8 py-4 rounded-2xl shadow-xl transition-all text-base border border-amber-400"
                >
                  <span>Pay ₦100 & Get Code</span>
                </a>

                <a
                  href="#how-it-works"
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-emerald-900/90 hover:bg-emerald-800 text-amber-300 font-bold px-8 py-4 rounded-2xl border border-emerald-700 shadow-lg transition-all text-base"
                >
                  <span>How It Works</span>
                </a>
              </div>
            </div>

            {/* Hero Card Visual */}
            <div className="lg:col-span-5 flex justify-center">
              <div className="w-full max-w-md bg-gradient-to-br from-emerald-900 to-emerald-950 p-8 rounded-3xl shadow-2xl border-4 border-amber-400 text-white relative transform rotate-1 hover:rotate-0 transition-transform">
                <div className="absolute -top-4 -right-4 bg-amber-500 text-emerald-950 font-extrabold text-xs px-4 py-1.5 rounded-full shadow uppercase tracking-wider">
                  PMC’26 Official
                </div>
                
                <div className="flex items-center space-x-3 mb-6">
                  <div className="w-12 h-12 rounded-full bg-white p-1 flex items-center justify-center border-2 border-amber-400 overflow-hidden shadow">
                    <img 
                      src="/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg" 
                      alt="PMC Logo" 
                      className="w-full h-full object-cover rounded-full"
                    />
                  </div>
                  <div>
                    <h3 className="font-bold text-amber-300 text-sm">PMC’26 Digital Greeting</h3>
                    <p className="text-xs text-emerald-300">Media Department</p>
                  </div>
                </div>

                <div className="bg-black/20 p-5 rounded-2xl border border-white/10 mb-6 space-y-2">
                  <p className="text-xs text-emerald-300 uppercase tracking-wider font-semibold">Sample Greeting Preview:</p>
                  <p className="text-sm font-serif italic text-emerald-100">
                    "May your stay at PMC’26 be filled with beneficial knowledge, righteous friendships and beautiful memories. Jazakallah Khair for being an amazing camper!"
                  </p>
                  <div className="pt-2 text-right text-xs font-bold text-amber-300">
                    — From Your Brother, Ahmad
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-emerald-300 pt-2 border-t border-emerald-800">
                  <span>Secure One-Time Code</span>
                  <span className="text-amber-400 font-bold">PMC’26</span>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* Manual Payment Section */}
      <ManualPaymentSection />

      {/* About Section */}
      <section id="about" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-emerald-900/10 border border-emerald-200 rounded-3xl p-8 sm:p-12">
          <div className="max-w-3xl mx-auto text-center space-y-4">
            <span className="text-xs font-bold bg-emerald-800 text-emerald-100 px-3 py-1 rounded-full uppercase tracking-wider">
              About PMC’26 Digital Greetings
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-emerald-950">
              Sharing Thoughtful Messages & Meaningful Moments
            </h2>
            <p className="text-gray-700 text-base leading-relaxed">
              {settings.about_text || 'PMC’26 Digital Greetings provides a simple way to share thoughtful messages, appreciation and memorable moments with friends, family members and fellow participants. Create a personalised greeting and make someone\'s PMC’26 experience more meaningful.'}
            </p>
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 bg-emerald-950 text-white rounded-3xl my-12 shadow-2xl">
        <div className="text-center space-y-3 mb-12">
          <span className="text-xs font-bold bg-emerald-900 text-amber-300 px-3 py-1 rounded-full uppercase tracking-wider border border-emerald-800">
            Simple Process
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold">How It Works</h2>
          <p className="text-emerald-300 max-w-xl mx-auto">
            Follow these five steps to send your personalised digital greeting card.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
          {[
            { step: '01', title: 'Receive Your Access Code', desc: 'Obtain your unique access code through the authorised PMC’26 administrative channel.' },
            { step: '02', title: 'Enter Your Code', desc: 'Visit the platform and verify your access code.' },
            { step: '03', title: 'Personalise Your Greeting', desc: 'Enter your name, recipient\'s name and your message.' },
            { step: '04', title: 'Preview Your Greeting', desc: 'Review your personalised greeting before submission.' },
            { step: '05', title: 'Submit Successfully', desc: 'Submit your greeting. Each access code can only be used once.' },
          ].map((item, idx) => (
            <div key={idx} className="bg-emerald-900/60 border border-emerald-800 p-6 rounded-2xl relative flex flex-col justify-between">
              <span className="text-3xl font-black text-amber-400 opacity-80 mb-2 block">{item.step}</span>
              <div>
                <h3 className="font-bold text-white text-base mb-1">{item.title}</h3>
                <p className="text-xs text-emerald-300 leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Sample Greeting Section */}
      <section className="max-w-4xl mx-auto px-4 py-8">
        <div className="bg-white border border-emerald-100 rounded-3xl p-8 sm:p-10 shadow-xl space-y-6 text-center">
          <span className="text-xs font-bold bg-amber-100 text-amber-800 px-3 py-1 rounded-full uppercase tracking-wider">
            Illustrative Sample
          </span>
          <h3 className="text-2xl font-extrabold text-emerald-950">A Greeting Worth Remembering</h3>
          <div className="bg-emerald-950 text-white p-6 sm:p-8 rounded-2xl border-2 border-amber-400 font-serif italic text-base sm:text-lg">
            "May your stay at PMC’26 be filled with beneficial knowledge, righteous friendships and beautiful memories. Jazakallah Khair for being an amazing camper!"
            <span className="block mt-4 text-xs font-sans not-italic text-amber-300 font-bold">— From Your Brother, Ahmad</span>
          </div>
          <p className="text-xs text-gray-500">
            * This is an illustrative sample of how your digital greeting card will appear to the recipient.
          </p>
        </div>
      </section>

      {/* WhatsApp Enquiries Section */}
      <section className="max-w-4xl mx-auto px-4 py-8">
        <div className="bg-gradient-to-r from-emerald-900 to-emerald-950 text-white p-8 sm:p-12 rounded-3xl shadow-2xl border-2 border-amber-400 text-center space-y-6">
          <div className="w-16 h-16 bg-amber-500 text-emerald-950 rounded-2xl flex items-center justify-center mx-auto shadow-lg">
            <MessageSquare className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-300 bg-emerald-800 px-3 py-1 rounded-full">
              Enquiries & Support
            </span>
            <h3 className="text-2xl sm:text-3xl font-extrabold">Need Help or Have a Question?</h3>
            <p className="text-sm sm:text-base text-emerald-200 max-w-lg mx-auto">
              Reach out to {handlerName} on WhatsApp for enquiries about digital greeting cards or assistance with your access code.
            </p>
            <p className="text-xl font-mono font-black text-white pt-1">{whatsappNumber}</p>
          </div>

          <div className="pt-2">
            <a
              href={whatsappLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center space-x-3 bg-amber-500 hover:bg-amber-600 text-emerald-950 font-extrabold px-8 py-4 rounded-2xl shadow-xl transition-all transform hover:scale-105 text-base"
            >
              <MessageSquare className="w-5 h-5" />
              <span>Chat on WhatsApp ({whatsappNumber})</span>
            </a>
          </div>
          <p className="text-xs text-emerald-300">
            Official WhatsApp enquiry line for the PMC’26 Media Department.
          </p>
        </div>
      </section>

      {/* Contact Section */}
      <section id="contact" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-gray-50 border border-gray-200 rounded-3xl p-8 sm:p-12 text-center space-y-4">
          <span className="text-xs font-bold bg-emerald-800 text-white px-3 py-1 rounded-full uppercase tracking-wider">
            Need Assistance?
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-emerald-950">
            PMC’26 Media Support Desk
          </h2>
          <p className="text-gray-600 max-w-lg mx-auto text-sm sm:text-base">
            For assistance with access codes or greeting submissions, please contact the authorised PMC’26 Media Department through its configured support channel.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-4 text-sm font-semibold text-emerald-900">
            <span className="flex items-center space-x-2 bg-white px-4 py-2 rounded-xl shadow border border-gray-200">
              <MapPin className="w-4 h-4 text-amber-500" />
              <span>PMC’26 Official Camp Grounds</span>
            </span>
            <a
              href={whatsappLink}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center space-x-2 bg-emerald-800 text-amber-300 px-4 py-2 rounded-xl shadow hover:bg-emerald-900 transition-colors"
            >
              <MessageSquare className="w-4 h-4" />
              <span>WhatsApp: {whatsappNumber}</span>
            </a>
          </div>
        </div>
      </section>

    </div>
  );
};
