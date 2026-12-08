import React from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck,
  Gavel,
  Link2,
  ShieldCheck,
  ShieldOff,
  ShieldQuestion,
  Flame,
  AlertTriangle,
  Archive,
} from 'lucide-react';
import { PaymentRecord } from '../types/payment';
import {
  PaymentIndex,
  PaymentStatus,
  designationPending,
  guarantorDiffersFromDesignated,
  STATUS_LABEL,
  formatShortId,
  guaranteeLocked,
  hasGuarantor,
  isLinkedDebt,
  isPledgedReceivable,
  paymentStatus,
  shortAddress,
} from '../utils/paymentRules';

const STATUS_STYLE: Record<PaymentStatus, { cls: string; icon: React.ReactNode }> = {
  claimed: { cls: 'bg-slate-100 text-slate-500', icon: <Archive className="h-3 w-3" /> },
  disputed: { cls: 'bg-rose-500/15 text-rose-700', icon: <Gavel className="h-3 w-3" /> },
  slashed: { cls: 'bg-rose-500/15 text-rose-700', icon: <Flame className="h-3 w-3" /> },
  linked: { cls: 'bg-violet-500/15 text-violet-700', icon: <Link2 className="h-3 w-3" /> },
  pledged: { cls: 'bg-violet-500/15 text-violet-700', icon: <Link2 className="h-3 w-3" /> },
  approved: { cls: 'bg-emerald-500/15 text-emerald-600', icon: <CheckCircle2 className="h-3 w-3" /> },
  review: { cls: 'bg-amber-500/15 text-amber-700', icon: <FileCheck className="h-3 w-3" /> },
  overdue: { cls: 'bg-orange-500/15 text-orange-700', icon: <AlertTriangle className="h-3 w-3" /> },
  awaiting: { cls: 'bg-slate-100 text-slate-700', icon: <Clock className="h-3 w-3" /> },
};

export const StatusBadge: React.FC<{ payment: PaymentRecord }> = ({ payment }) => {
  const status = paymentStatus(payment);
  const { cls, icon } = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>
      {icon} {STATUS_LABEL[status]}
    </span>
  );
};

/** Información de garante y de cruce de deudas, si las hay. */
export const PaymentRelations: React.FC<{ payment: PaymentRecord; index: PaymentIndex }> = ({
  payment,
  index,
}) => {
  const items: React.ReactNode[] = [];

  if (hasGuarantor(payment)) {
    items.push(
      <div key="g" className="flex items-center gap-1.5">
        {guaranteeLocked(payment) ? (
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <ShieldOff className="h-3.5 w-3.5 text-slate-500" />
        )}
        <span className="text-slate-500">Garante</span>
        <span className="font-mono text-slate-800">{shortAddress(payment.guarantor)}</span>
        <span className="text-slate-500">·</span>
        <span className={guaranteeLocked(payment) ? 'font-mono text-emerald-600' : 'text-slate-500'}>
          {guaranteeLocked(payment) ? `${payment.guarantorAmountEth} ETH depositados` : 'garantía ya liberada o ejecutada'}
        </span>
      </div>
    );
  }

  if (designationPending(payment)) {
    items.push(
      <div key="d" className="flex items-center gap-1.5">
        <ShieldQuestion className="h-3.5 w-3.5 text-amber-600" />
        <span className="text-slate-500">Garante designado</span>
        <span className="font-mono text-slate-800">{shortAddress(payment.designatedGuarantor!)}</span>
        <span className="text-slate-500">·</span>
        <span className="text-amber-700">pendiente de depósito (addGuarantor)</span>
      </div>
    );
  } else if (guarantorDiffersFromDesignated(payment)) {
    items.push(
      <div key="d" className="flex items-center gap-1.5">
        <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
        <span className="text-orange-700">
          El garante no es el designado por el deudor ({shortAddress(payment.designatedGuarantor!)}).
        </span>
      </div>
    );
  }

  if (isLinkedDebt(payment)) {
    const linked = index.get(payment.paidWithPaymentId);
    items.push(
      <div key="l" className="flex items-center gap-1.5">
        <Link2 className="h-3.5 w-3.5 text-violet-600" />
        <span className="text-slate-500">Cubierto con el cobro</span>
        <span className="font-mono text-violet-700">{formatShortId(payment.paidWithPaymentId)}</span>
        {linked && (
          <span className="text-slate-500">
            ({linked.payedEth} / {linked.amountEth} ETH fondeados)
          </span>
        )}
      </div>
    );
  }

  if (isPledgedReceivable(payment)) {
    items.push(
      <div key="p" className="flex items-center gap-1.5">
        <Link2 className="h-3.5 w-3.5 text-violet-600" />
        <span className="text-slate-500">Respalda la deuda</span>
        <span className="font-mono text-violet-700">{formatShortId(payment.paysPaymentId)}</span>
      </div>
    );
  }

  if (payment.parentPaymentId) {
    items.push(
      <div key="s" className="flex items-center gap-1.5">
        <span className="text-slate-500">Dividido del pago</span>
        <span className="font-mono text-slate-700">{formatShortId(payment.parentPaymentId)}</span>
      </div>
    );
  }

  if (items.length === 0) return null;
  return (
    <div className="mt-3 space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
      {items}
    </div>
  );
};

/** Botón de acción con tono y motivo de deshabilitado como tooltip. */
export const ActionButton: React.FC<{
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  tone?: 'primary' | 'emerald' | 'sky' | 'rose' | 'amber' | 'violet' | 'neutral';
  disabled?: boolean;
  title?: string;
}> = ({ onClick, icon, label, tone = 'neutral', disabled, title }) => {
  const tones = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-500 font-bold',
    emerald: 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 font-bold',
    sky: 'border border-sky-500/40 bg-sky-500/15 text-sky-700 hover:bg-sky-500/25 font-bold',
    rose: 'border border-rose-500/40 bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 font-bold',
    amber: 'border border-amber-500/40 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 font-bold',
    violet: 'border border-violet-500/40 bg-violet-500/15 text-violet-700 hover:bg-violet-500/25 font-bold',
    neutral: 'border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-100 font-medium',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]}`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
};
