import React, { useState } from 'react';
import { Gavel } from 'lucide-react';
import { ethers } from 'ethers';
import { PaymentRecord } from '../types/payment';
import { PaymentIndex, disputeBlockedByLink, disputeValueNeeded } from '../utils/paymentRules';
import { ModalShell, ModalActions } from './ModalShell';

interface DisputeModalProps {
  payment: PaymentRecord;
  index: PaymentIndex;
  onClose: () => void;
  onConfirmDispute: (paymentId: string, valueWei: ethers.BigNumber, reason: string) => Promise<unknown>;
}

/**
 * disputePayment(_paymentId): congela el cobro del proveedor. El contrato exige que el pago
 * esté fondeado por completo, así que se envía como msg.value lo que falte.
 */
export const DisputeModal: React.FC<DisputeModalProps> = ({ payment, index, onClose, onConfirmDispute }) => {
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const value = disputeValueNeeded(payment, index);
  const blocked = disputeBlockedByLink(payment, index);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    setSubmitting(true);
    try {
      await onConfirmDispute(payment.id, value, reason.trim());
      onClose();
    } catch {
      // el error ya se muestra en el banner global
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="Disputar entregable (disputePayment)"
      subtitle={`Pago ${payment.shortId} · ${payment.amountEth} ETH`}
      icon={<Gavel className="h-4 w-4" />}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <p className="text-slate-700">
          Mientras dure la disputa, el proveedor no puede cobrar ni penalizarte. Solo tú puedes retirarla.
          El contrato exige que el pago esté fondeado por completo.
        </p>

        {blocked ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-800">
            Esta deuda está cubierta por un cruce y el cobro vinculado todavía no tiene fondos suficientes.
            Con un cruce no se puede enviar ETH adicional, así que aún no se puede disputar.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
            ETH a enviar ahora (msg.value):{' '}
            <span className="font-mono font-bold text-slate-900">{ethers.utils.formatEther(value)} ETH</span>
            {value.isZero() && <span className="text-slate-500"> — ya está fondeado por completo</span>}
          </div>
        )}

        <div>
          <label htmlFor="dispute-reason" className="block font-semibold uppercase tracking-wider text-slate-700">
            Motivo (se publica en el log de actividad IPFS)
          </label>
          <textarea
            id="dispute-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ej.: el entregable no cumple los requisitos 2 y 4 del acuerdo"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
          />
        </div>

        <ModalActions
          onCancel={onClose}
          submitting={submitting}
          disabled={blocked}
          tone="rose"
          submitLabel="Abrir disputa"
          icon={<Gavel className="h-4 w-4" />}
        />
      </form>
    </ModalShell>
  );
};
