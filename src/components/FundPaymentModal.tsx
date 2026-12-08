import React, { useState } from 'react';
import { Wallet, Coins } from 'lucide-react';
import { ethers } from 'ethers';
import { PaymentRecord } from '../types/payment';
import { designationPending, remainingWei, shortAddress } from '../utils/paymentRules';
import { ModalShell, ModalActions } from './ModalShell';

interface FundPaymentModalProps {
  payment: PaymentRecord;
  onClose: () => void;
  onConfirmFund: (paymentId: string, amountEth: string) => Promise<unknown>;
}

/** pay(_paymentId): deposita ETH en el escrow, sin superar lo adeudado. */
export const FundPaymentModal: React.FC<FundPaymentModalProps> = ({ payment, onClose, onConfirmFund }) => {
  const remaining = remainingWei(payment);
  const remainingEth = ethers.utils.formatEther(remaining);
  const [fundEth, setFundEth] = useState<string>(remainingEth);
  const [submitting, setSubmitting] = useState<boolean>(false);

  let fundWei = ethers.BigNumber.from(0);
  try {
    fundWei = ethers.utils.parseEther(fundEth || '0');
  } catch {
    // entrada inválida
  }
  const valid = fundWei.gt(0) && fundWei.lte(remaining);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    try {
      await onConfirmFund(payment.id, fundEth);
      onClose();
    } catch {
      // el error ya se muestra en el banner global
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="Fondear pago (pay)"
      subtitle={`Pago ${payment.shortId} · Pendiente: ${remainingEth} ETH`}
      icon={<Coins className="h-4 w-4" />}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div>
            <span className="text-slate-500">Compromiso total</span>
            <div className="font-mono text-sm font-bold text-slate-900">{payment.amountEth} ETH</div>
          </div>
          <div>
            <span className="text-slate-500">Ya depositado</span>
            <div className="font-mono text-sm font-bold text-emerald-600">{payment.payedEth} ETH</div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="fund-amount" className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Importe a depositar (ETH)
            </label>
            <button
              type="button"
              onClick={() => setFundEth(remainingEth)}
              className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-emerald-700 hover:border-indigo-500/50"
            >
              Máx. ({remainingEth} ETH)
            </button>
          </div>
          <input
            id="fund-amount"
            type="number"
            step="any"
            min="0"
            required
            value={fundEth}
            onChange={(e) => setFundEth(e.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          {!valid && fundEth && (
            <p className="mt-1.5 text-[11px] text-rose-700">
              El importe debe ser mayor que 0 y no superar {remainingEth} ETH.
            </p>
          )}
          {valid && fundWei.eq(remaining) && designationPending(payment) && (
            <p className="mt-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              Con este depósito el pago queda completo y el garante designado (
              {shortAddress(payment.designatedGuarantor!)}) ya no podrá depositar su garantía: el contrato solo acepta
              garantías en pagos sin saldar.
            </p>
          )}
        </div>

        <ModalActions
          onCancel={onClose}
          submitting={submitting}
          disabled={!valid}
          submitLabel={`Depositar ${fundEth || '0'} ETH`}
          icon={<Wallet className="h-4 w-4" />}
        />
      </form>
    </ModalShell>
  );
};
