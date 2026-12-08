// The app's one shared dialog: a portal overlay, Escape and Android back close it, focus stays inside.
// Lab reuses it through components/lab/ui.tsx. Use it for any new confirm / notice / small form
// instead of window.alert/confirm or another hand-built overlay.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { pushBackInterceptor } from '../hooks/useAppNavigation';

const SHADOW_SM = '4px 4px 8px rgba(163, 177, 198, 0.4), -4px -4px 8px rgba(255, 255, 255, 0.8)';

interface DialogProps {
    title: string;
    onClose: () => void;
    children: React.ReactNode;
    /** Buttons that stay in view while the body scrolls (the keyboard can leave little room). */
    footer?: React.ReactNode;
}

/**
 * Portal dialog in Cycle's pattern (Settings dialogs, CycleInsightModal): fixed overlay,
 * Escape closes it, and Android back closes it through pushBackInterceptor instead of leaving the screen.
 */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export const Dialog: React.FC<DialogProps> = ({ title, onClose, children, footer }) => {
    const box = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useEffect(() => {
        // Focus moves into the dialog, Tab stays inside it, and focus goes back to where it was on close.
        const before = document.activeElement as HTMLElement | null;
        const items = () => Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
        (items()[0] ?? box.current)?.focus();
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { closeRef.current(); return; }
            if (e.key !== 'Tab') return;
            const list = items();
            if (list.length === 0) { e.preventDefault(); return; }
            const first = list[0], last = list[list.length - 1], at = document.activeElement;
            if (e.shiftKey && (at === first || !box.current?.contains(at))) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && (at === last || !box.current?.contains(at))) { e.preventDefault(); first.focus(); }
        };
        window.addEventListener('keydown', onKeyDown);
        const releaseBack = pushBackInterceptor(() => closeRef.current());
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            releaseBack();
            before?.focus?.();
        };
    }, []);

    return createPortal((
        <>
            <div className="app-dialog-backdrop fixed inset-0 bg-black/40 z-[301]" onClick={onClose} />
            <div
                ref={box}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className="app-dialog-box fixed left-4 right-4 top-1/2 -translate-y-1/2 z-[302] outline-none bg-[#F0F2F5] rounded-[28px] p-5 max-w-sm mx-auto flex flex-col"
            >
                <h2 className="text-base font-bold text-slate-700 mb-3 shrink-0">{title}</h2>
                <div className="min-h-0 overflow-y-auto -mx-1 px-1 py-1 -my-1">{children}</div>
                {footer && <div className="shrink-0 pt-4">{footer}</div>}
            </div>
        </>
    ), document.body);
};

/** A button for a dialog footer. `danger` is the red button for something that cannot be undone. */
export const DialogButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }> = ({ variant = 'secondary', className = '', style, ...rest }) => {
    const look = variant === 'primary' ? 'bg-[#5b7a82] text-white'
        : variant === 'danger' ? 'bg-rose-600 text-white'
            : 'bg-[#F0F2F5] text-slate-600';
    return (
        <button
            type="button"
            {...rest}
            className={`rounded-2xl px-5 py-3.5 text-sm font-bold transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed ${look} ${className}`}
            style={{ boxShadow: SHADOW_SM, ...style }}
        />
    );
};

/** Yes / no confirm in the same style. */
export const ConfirmDialog: React.FC<{
    title: string;
    message?: React.ReactNode;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    onCancel: () => void;
    /** Red confirm button, for deleting or replacing data. */
    destructive?: boolean;
}> = ({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, destructive }) => (
    <Dialog
        title={title}
        onClose={onCancel}
        footer={(
            <div className="flex gap-3">
                <DialogButton className="flex-1" onClick={onCancel}>{cancelLabel}</DialogButton>
                <DialogButton variant={destructive ? 'danger' : 'primary'} className="flex-1" onClick={onConfirm}>{confirmLabel}</DialogButton>
            </div>
        )}
    >
        {message && <div className="text-xs text-slate-600 space-y-2">{message}</div>}
    </Dialog>
);

/** A message with one button. Closing it any other way (Escape, back, backdrop) counts as the button. */
export const NoticeDialog: React.FC<{
    title: string;
    message?: React.ReactNode;
    okLabel: string;
    onClose: () => void;
}> = ({ title, message, okLabel, onClose }) => (
    <Dialog
        title={title}
        onClose={onClose}
        footer={<DialogButton variant="primary" className="w-full" onClick={onClose}>{okLabel}</DialogButton>}
    >
        {message && <div className="text-xs text-slate-600 space-y-2">{message}</div>}
    </Dialog>
);
