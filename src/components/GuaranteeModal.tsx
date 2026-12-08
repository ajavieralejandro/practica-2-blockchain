import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { ethers } from 'ethers';
import { PaymentRecord } from '../types/payment';
import { remainingWei, shortAddress } from '../utils/paymentRules';
import { ModalShell, ModalActions } from './ModalShell';

interface GuaranteeModalProps {
  payment: PaymentRecord;
  onClose: () => void;
  onConfirm: (paymentId: string, amountEth: string) => Promise<unknown>;
}

/** addGuarantor(_paymentId): deposita ETH como respaldo del pago. */
export const GuaranteeModal: React.FC<GuaranteeModalProps> = ({ payment, onClose, onConfirm }) => {
  const suggested = ethers.utils.formatEther(remainingWei(payment));
  const [amountEth, setAmountEth] = useState<string>(suggested);
  const [submitting, setSubmitting] = useState<boolean>(false);

  let amountWei = ethers.BigNumber.from(0);
  try {
    amountWei = ethers.utils.parseEther(amountEth || '0');
  } catch {
    // entrada inválida
  }
  const valid = amountWei.gt(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    try {
      await onConfirm(payment.id, amountEth);
      onClose();
    } catch {
      // el error ya se muestra en el banner global
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="Ser garante (addGuarantor)"
      subtitle={`Pago ${payment.shortId} · ${payment.amountEth} ETH`}
      icon={<ShieldCheck className="h-4 w-4" />}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[10px] uppercase text-slate-500">Deudor</div>
            <div className="mt-1 font-mono text-slate-800">{shortAddress(payment.debtor)}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[10px] uppercase text-slate-500">Beneficiario</div>
            <div className="mt-1 font-mono text-slate-800">{shortAddress(payment.beneficiary)}</div>
          </div>
        </div>

        <ul className="list-disc space-y-1 pl-4 text-slate-700">
          <li>
            Si el deudor no paga a tiempo y hay entregable, el beneficiario se queda con tu depósito
            (<code className="font-mono">slashPayer</code> o <code className="font-mono">executeGuarantee</code>).
          </li>
          <li>
            Si el deudor paga por completo o cubre la deuda con un cruce, recuperas tu depósito con{' '}
            <code className="font-mono">withdrawGuarantee</code>.
          </li>
        </ul>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="guarantee-amount" className="font-semibold uppercase tracking-wider text-slate-700">
              Depósito de garantía (ETH)
            </label>
            <button
              type="button"
              onClick={() => setAmountEth(suggested)}
              className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-emerald-700 hover:border-indigo-500/50"
            >
              Cubrir lo pendiente ({suggested} ETH)
            </button>
          </div>
          <input
            id="guarantee-amount"
            type="number"
            step="any"
            min="0"
            required
            value={amountEth}
            onChange={(e) => setAmountEth(e.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <ModalActions
          onCancel={onClose}
          submitting={submitting}
          disabled={!valid}
          submitLabel={`Depositar ${amountEth || '0'} ETH`}
          icon={<ShieldCheck className="h-4 w-4" />}
        />
      </form>
    </ModalShell>
  );
};
