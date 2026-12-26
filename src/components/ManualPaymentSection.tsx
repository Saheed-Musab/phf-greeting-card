import React, { useState } from 'react';
import { Copy, Check, MessageSquare, CreditCard, ShieldCheck, Sparkles, AlertCircle } from 'lucide-react';

export const ManualPaymentSection: React.FC = () => {
  const [copied, setCopied] = useState(false);
  const accountNumber = '9131965021';
  const amount = '₦100';
  const accountName = 'Bakrin Zayyad Olamilekan';
  const bankName = 'Opay';
  const primaryWhatsApp = '+234 913 196 5021';
  const altContact = '08101170812';

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // Fallback for older browsers
      const textArea = document.createElement('textarea');
      textArea.value = accountNumber;
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      } catch (e) {
        console.error('Failed to copy', e);
      }
      document.body.removeChild(textArea);
    }
  };

  const defaultMsg = encodeURIComponent(
    `Assalamu Alaikum. I have made my ₦100 payment for PMC’26 Digital Greetings.\nName: [Enter Full Name]\nPayment Account: Opay\nAmount: ₦100\nPlease find my payment evidence attached. Kindly verify my payment and send my access code.\nJazakumullahu Khairan.`
  );

  const whatsappUrl = `https://wa.me/2349131965021?text=${defaultMsg}`;

  return (
    <section id="manual-payment" className="max-w-4xl mx-auto px-4 py-8">
      <div className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-950 text-white rounded-3xl shadow-2xl border-2 border-amber-400 p-6 sm:p-10 space-y-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>

        {/* Header */}
        <div className="text-center space-y-3 relative z-10">
          <div className="inline-flex items-center space-x-2 bg-emerald-900/90 border border-emerald-700 px-4 py-1.5 rounded-full text-xs sm:text-sm text-amber-300 shadow-inner">
            <CreditCard className="w-4 h-4 text-amber-400" />
            <span className="font-semibold uppercase tracking-wider">Manual ₦100 Payment & Access Code Request</span>
          </div>
          <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
            Get Your PMC’26 Access Code
          </h2>
          <p className="text-sm sm:text-base text-emerald-200 max-w-2xl mx-auto leading-relaxed">
            Access codes are issued securely after manual payment verification by the administrator. Follow the simple steps below to obtain your code.
          </p>
        </div>

        {/* Account Details Box */}
        <div className="bg-white text-emerald-950 rounded-2xl p-6 sm:p-8 shadow-xl border border-amber-200 space-y-6 relative z-10">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-6 border-b border-gray-200">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-600 bg-amber-50 px-3 py-1 rounded-full">
                Payment Account Details
              </span>
              <h3 className="text-2xl sm:text-3xl font-black mt-2 text-emerald-950 font-mono">
                {accountNumber}
              </h3>
              <p className="text-sm font-semibold text-gray-700 mt-1">
                {bankName} — <span className="text-emerald-900">{accountName}</span>
              </p>
            </div>

            <div className="text-center sm:text-right">
              <span className="text-xs text-gray-500 block">Amount Required</span>
              <span className="text-3xl font-black text-amber-600">{amount}</span>
            </div>
          </div>

          <div className="flex justify-center">
            <button
              onClick={handleCopyAccount}
              className={`w-full sm:w-auto inline-flex items-center justify-center space-x-2 px-6 py-3.5 rounded-xl font-bold text-base shadow transition-all ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-amber-500 hover:bg-amber-600 text-emerald-950 transform hover:scale-105'
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-5 h-5" />
                  <span>Account Number Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-5 h-5" />
                  <span>Copy Account Number</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Step-by-Step Instructions */}
        <div className="space-y-4 relative z-10">
          <h3 className="text-lg font-bold text-amber-300 flex items-center space-x-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <span>Payment Instructions For Users</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                step: '1',
                title: 'Copy Account Number',
                desc: 'Click the Copy Account Number button above to copy 9131965021 (Opay).',
              },
              {
                step: '2',
                title: 'Transfer Exactly ₦100',
                desc: 'Open your banking app or Opay and transfer exactly ₦100 to the account name Bakrin Zayyad Olamilekan.',
              },
              {
                step: '3',
                title: 'Save Payment Receipt',
                desc: 'Take a screenshot or save your successful payment receipt / transaction slip.',
              },
              {
                step: '4',
                title: 'Send on WhatsApp',
                desc: 'Click the WhatsApp Payment Confirmation button below to send your payment evidence.',
              },
              {
                step: '5',
                title: 'Include Camper Details',
                desc: 'Include your full name and PMC’26 camper details in your WhatsApp message.',
              },
              {
                step: '6',
                title: 'Receive Your Access Code',
                desc: 'Wait for the administrator to verify your payment and manually send your access code.',
              },
            ].map((item) => (
              <div key={item.step} className="bg-emerald-900/60 border border-emerald-800 p-5 rounded-2xl flex items-start space-x-4">
                <span className="w-8 h-8 rounded-full bg-amber-500 text-emerald-950 font-black text-sm flex items-center justify-center shrink-0">
                  {item.step}
                </span>
                <div className="space-y-1">
                  <h4 className="font-bold text-white text-sm">{item.title}</h4>
                  <p className="text-xs text-emerald-200 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* WhatsApp Action */}
        <div className="bg-emerald-900/90 border border-emerald-700 p-6 rounded-2xl text-center space-y-4 relative z-10">
          <div className="space-y-1">
            <h4 className="font-bold text-white text-base">Ready with your payment evidence?</h4>
            <p className="text-xs text-emerald-300 max-w-md mx-auto">
              Click below to open WhatsApp with your pre-filled confirmation message. Attach your receipt and send.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-8 py-4 rounded-xl shadow-xl transition-all transform hover:scale-105 text-sm sm:text-base border border-emerald-500"
            >
              <MessageSquare className="w-5 h-5 text-amber-300" />
              <span>WhatsApp Payment Confirmation ({primaryWhatsApp})</span>
            </a>
          </div>

          <div className="pt-2 text-xs text-emerald-300 flex flex-wrap items-center justify-center gap-4 border-t border-emerald-800">
            <span>Alternative Confirmation Contact: <strong className="text-amber-300">{altContact}</strong></span>
            <span>•</span>
            <span className="text-amber-200 font-semibold">Manual Verification & Issuance Only</span>
          </div>
        </div>

      </div>
    </section>
  );
};
