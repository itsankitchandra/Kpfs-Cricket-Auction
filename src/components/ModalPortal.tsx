import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalPortalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  zIndexClass?: string;
  borderClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Renders an accessible, viewport-centered modal directly onto `document.body` so
 * scrolled tabs, transformed containers, and shorter laptop viewports never push
 * the dialog down or hide action buttons below the fold.
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-2xl',
  zIndexClass = 'z-[70]',
  borderClass = 'border-slate-200 dark:border-white/15',
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-slate-950/75 p-3 sm:p-5 backdrop-blur-sm`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidthClass} max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border ${borderClass} bg-white text-slate-900 dark:bg-[#0B1222] dark:text-white shadow-2xl`}
      >
        {/* Sticky Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 px-5 py-3.5 bg-slate-50/90 dark:bg-slate-950/60">
          <div className="flex items-center gap-3 min-w-0">
            {icon}
            <div className="min-w-0">
              <h3 className="truncate font-geo text-base sm:text-lg font-extrabold uppercase text-slate-900 dark:text-white">
                {title}
              </h3>
              {subtitle && (
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Compact Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">{children}</div>

        {/* Sticky Footer */}
        {footer && (
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 dark:border-white/10 px-5 py-3 bg-slate-50/90 dark:bg-slate-950/60">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
