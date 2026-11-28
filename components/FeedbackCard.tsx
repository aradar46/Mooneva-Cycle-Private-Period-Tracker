import React from 'react';
import { useTranslation } from 'react-i18next';
import { FEEDBACK_MAILTO } from '../utils/feedback';

// The "Help us build something you love" card with the mail button. Settings and Lab home show it; only the text under the title differs.
export const FeedbackCard: React.FC<{ desc: string }> = ({ desc }) => {
  const { t } = useTranslation();
  return (
    <div className="bg-gradient-to-br from-[#7598a0] to-[#5b7a82] rounded-2xl p-6 text-white shadow-lg shadow-[#7598a0]/20 relative overflow-hidden group">
      <div className="absolute top-0 right-0 w-32 h-32 bg-white opacity-10 blur-2xl rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-125 transition-transform duration-700 pointer-events-none" />

      <div className="relative z-10">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center text-xl backdrop-blur-sm">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
          </div>
          <h3 className="text-lg font-bold">{t('settings.feedback_title')}</h3>
        </div>

        <p className="text-blue-50 text-sm leading-relaxed mb-6 font-medium">
          {desc}
        </p>

        <a
          href={FEEDBACK_MAILTO}
          className="block w-full text-center bg-white text-[#5b7a82] py-3 rounded-xl font-bold text-sm shadow-sm active:scale-[0.98] transition-all hover:bg-slate-50"
        >
          {t('settings.feedback_button')}
        </a>
      </div>
    </div>
  );
};
