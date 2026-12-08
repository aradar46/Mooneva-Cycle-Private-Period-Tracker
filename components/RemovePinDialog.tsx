import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogButton } from './Dialog';
import { PIN_MAX_LENGTH, normalizePinInput, verifyPin } from '../utils/pin';
import { clearLockoutState, lockoutSecondsLeft, recordWrongPin, storedTriesLeft } from '../utils/pinLockout';
import type { AppSettings } from '../types';

interface RemovePinDialogProps {
  settings: AppSettings;
  onCancel: () => void;
  onRemoved: () => void;
}

/**
 * Asks for the current PIN before it can be removed. Uses the same verifyPin and the same
 * wrong-try counter / lockout as the lock screen (utils/pinLockout.ts).
 */
export const RemovePinDialog: React.FC<RemovePinDialogProps> = ({ settings, onCancel, onRemoved }) => {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const [triesLeft, setTriesLeft] = useState<number | null>(storedTriesLeft);
  const [lockoutRemaining, setLockoutRemaining] = useState(lockoutSecondsLeft);
  const [isVerifying, setIsVerifying] = useState(false);
  // False until a wrong try is made in this dialog: a count stored earlier is shown neutral, not as an error.
  const [hasFailed, setHasFailed] = useState(false);
  const isLockedOut = lockoutRemaining > 0;

  useEffect(() => {
    if (lockoutRemaining <= 0) return;
    const timer = setInterval(() => {
      setLockoutRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          clearLockoutState();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemaining]);

  const submit = async () => {
    if (isLockedOut || isVerifying || !input) return;
    setIsVerifying(true);
    try {
      const ok = await verifyPin(input, settings.pinHash, settings.pinSalt, settings.pin);
      if (ok) {
        clearLockoutState();
        onRemoved();
        return;
      }
      const { lockedFor, triesLeft: left } = recordWrongPin();
      if (lockedFor > 0) setLockoutRemaining(lockedFor);
      setTriesLeft(left);
      setHasFailed(true);
      setInput('');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <Dialog
      title={t('settings.remove_pin_confirm_title')}
      onClose={onCancel}
      footer={(
        <div className="flex gap-3">
          <DialogButton className="flex-1" onClick={onCancel}>{t('common.cancel')}</DialogButton>
          <DialogButton
            variant="danger"
            className="flex-1"
            onClick={submit}
            disabled={isLockedOut || isVerifying || input.length === 0}
          >
            {t('settings.remove_pin_confirm')}
          </DialogButton>
        </div>
      )}
    >
      <div className="text-xs text-slate-600 space-y-3">
        <p>{t('settings.remove_pin_confirm_body')}</p>
        <p>{t('settings.remove_pin_enter')}</p>
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={PIN_MAX_LENGTH}
          placeholder={t('settings.pin_placeholder')}
          value={input}
          disabled={isLockedOut || isVerifying}
          onChange={(e) => setInput(normalizePinInput(e.target.value))}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          className="w-full bg-white border border-slate-300 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#7598a0]/30 outline-none disabled:opacity-50 disabled:bg-slate-100"
          autoComplete="one-time-code"
        />
        <p role="alert" className={`text-xs text-center min-h-[1rem] ${hasFailed || isLockedOut ? 'text-rose-600' : 'text-slate-400'}`}>
          {isLockedOut
            ? t('settings.pin_locked_out', { seconds: lockoutRemaining })
            : triesLeft !== null
              ? t(hasFailed ? 'settings.pin_wrong_tries' : 'settings.pin_tries_left', { count: triesLeft })
              : ''}
        </p>
      </div>
    </Dialog>
  );
};
