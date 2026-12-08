import React, { useState } from 'react';
import { Scissors, ExternalLink, FileCode2, ArrowRight, CheckCircle2 } from 'lucide-react';
import { ethers } from 'ethers';
import { PaymentRecord } from '../types/payment';
import { getIpfsGatewayUrl } from '../services/ipfsService';
import { splitValueNeeded } from '../utils/paymentRules';
import { ModalShell, ModalActions } from './ModalShell';

interface SplitApproveModalProps {
  payment: PaymentRecord;
  onClose: () => void;
  onConfirmSplit: (paymentId: string, amountEth: string) => Promise<unknown>;
}

const trimEth = (wei: ethers.BigNumber) =>
  ethers.utils.formatEther(wei).replace(/\.0$/, '');

/**
 * splitAndApproveMilestone(_paymentId, _amount): aprueba `_amount` del pago.
 * El contrato usa primero lo ya depositado y solo pide como msg.value lo que falte.
 * Si se aprueba el 100%, el pago se aprueba en el sitio; si no, se divide en un sub-pago aprobado.
 */
export const SplitApproveModal: React.FC<SplitApproveModalProps> = ({
  payment,
  onClose,
  onConfirmSplit,
}) => {
  const totalWei = ethers.BigNumber.from(payment.amountWei);
  const [amountEth, setAmountEth] = useState<string>(payment.amountEth);
  const [submitting, setSubmitting] = useState<boolean>(false);

  let amountWei = ethers.BigNumber.from(0);
  try {
    amountWei = ethers.utils.parseEther(amountEth || '0');
  } catch {
    // entrada inválida: se trata como 0
  }
  const isFull = amountWei.eq(totalWei);
  const valid = amountWei.gt(0) && amountWei.lte(totalWei) && (!payment.wasSlashed || isFull);
  const valueToSend = valid ? splitValueNeeded(payment, amountWei) : ethers.BigNumber.from(0);
  const remaining = valid ? totalWei.sub(amountWei) : totalWei;

  const applyPreset = (ratio: number) => {
    const wei = totalWei.mul(Math.round(ratio * 10000)).div(10000);
    setAmountEth(ethers.utils.formatEther(wei));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    try {
      await onConfirmSplit(payment.id, amountEth);
      onClose();
    } catch {
      // el error ya se muestra en el banner global
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="Aprobar hito (splitAndApproveMilestone)"
      subtitle={`Pago ${payment.shortId} · ${payment.payedEth} / ${payment.amountEth} ETH fondeados`}
      icon={<Scissors className="h-4 w-4" />}
      onClose={onClose}
      width="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <FileCode2 className="h-3.5 w-3.5 text-sky-600" />
              Entregable a aprobar
            </span>
            <a
              href={getIpfsGatewayUrl(payment.deliverableCID)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline"
            >
              <span>Revisar en el gateway</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="mt-1.5 truncate font-mono text-xs text-slate-800">{payment.deliverableCID}</p>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="split-amount" className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Monto a aprobar (ETH)
            </label>
            {!payment.wasSlashed && (
              <div className="flex items-center gap-1">
                {[0.25, 0.5, 0.75, 1].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => applyPreset(r)}
                    className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-indigo-500/50 hover:text-emerald-700"
                  >
                    {r * 100}%
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            id="split-amount"
            type="number"
            step="any"
            min="0"
            required
            readOnly={payment.wasSlashed}
            value={amountEth}
            onChange={(e) => setAmountEth(e.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          {payment.wasSlashed && (
            <p className="mt-1.5 text-[11px] text-amber-700">
              Este pago fue penalizado: el contrato solo permite aprobar el 100%.
            </p>
          )}
          {!valid && amountEth && !payment.wasSlashed && (
            <p className="mt-1.5 text-[11px] text-rose-700">
              El monto debe ser mayor que 0 y no superar {payment.amountEth} ETH.
            </p>
          )}
        </div>

        <div className="grid grid-cols-3 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
          <div>
            <div className="text-[11px] text-slate-500">{isFull ? 'Se aprueba el pago' : 'Sub-pago aprobado'}</div>
            <div className="font-mono text-sm font-bold text-emerald-600">{trimEth(valid ? amountWei : ethers.BigNumber.from(0))} ETH</div>
            <div className="text-[10px] text-emerald-600">Cobrable de inmediato</div>
          </div>
          <div className="flex justify-center text-slate-400">
            <ArrowRight className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Queda pendiente</div>
            <div className="font-mono text-sm font-bold text-slate-800">{trimEth(remaining)} ETH</div>
            <div className="text-[10px] text-slate-500">{isFull ? 'Nada' : 'En el pago original'}</div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          ETH a enviar ahora (msg.value):{' '}
          <span className="font-mono font-bold text-slate-900">{trimEth(valueToSend)} ETH</span>
          <span className="text-slate-500"> — se usa primero lo ya depositado ({payment.payedEth} ETH)</span>
        </div>

        <ModalActions
          onCancel={onClose}
          submitting={submitting}
          disabled={!valid}
          submitLabel={isFull ? 'Aprobar el 100%' : 'Dividir y aprobar'}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
      </form>
    </ModalShell>
  );
};
