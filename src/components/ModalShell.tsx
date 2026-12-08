import React from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  width?: 'md' | 'lg';
}

/** Contenedor común de las ventanas modales de la dApp. */
export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  icon,
  onClose,
  children,
  width = 'md',
}) => {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
    onClick={onClose}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => e.stopPropagation()}
      className={`w-full ${width === 'lg' ? 'max-w-lg' : 'max-w-md'} rounded-2xl border border-slate-200 bg-white shadow-2xl`}
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            {icon}
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="font-mono text-xs text-slate-500">{subtitle}</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="p-6">{children}</div>
    </div>
  </div>
  );
};

export const ModalActions: React.FC<{
  onCancel: () => void;
  submitLabel: string;
  submitting: boolean;
  disabled?: boolean;
  tone?: 'emerald' | 'rose' | 'amber' | 'sky';
  icon?: React.ReactNode;
}> = ({ onCancel, submitLabel, submitting, disabled, tone = 'emerald', icon }) => {
  const tones = {
    emerald: 'bg-indigo-600 text-white hover:bg-indigo-500',
    rose: 'bg-rose-600 text-white hover:bg-rose-500',
    amber: 'bg-amber-400 text-amber-950 hover:bg-amber-300',
    sky: 'bg-sky-600 text-white hover:bg-sky-500',
  };
  return (
    <div className="flex items-center justify-end gap-2.5 pt-2">
      <button
        type="button"
        onClick={onCancel}
        className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
      >
        Cancelar
      </button>
      <button
        type="submit"
        disabled={submitting || disabled}
        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold shadow-sm transition disabled:opacity-50 ${tones[tone]}`}
      >
        {icon}
        <span>{submitting ? 'Firmando en MetaMask...' : submitLabel}</span>
      </button>
    </div>
  );
};
