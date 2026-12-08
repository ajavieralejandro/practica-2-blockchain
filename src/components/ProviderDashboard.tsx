import React, { useState } from 'react';
import {
  Upload,
  Coins,
  ExternalLink,
  CheckCircle2,
  Filter,
  Send,
  Flame,
  ShieldCheck,
  Info,
  Link2,
} from 'lucide-react';
import { PaymentRecord } from '../types/payment';
import { IPFSManager } from './IPFSManager';
import { getIpfsGatewayUrl } from '../services/ipfsService';
import {
  PaymentIndex,
  canExecuteGuarantee,
  canSlash,
  claimProblem,
  isBeneficiary,
  isLinkedCreditor,
  shortAddress,
} from '../utils/paymentRules';
import { ActionButton, PaymentRelations, StatusBadge } from './PaymentBadges';

interface ProviderDashboardProps {
  account: string;
  payments: PaymentRecord[];
  index: PaymentIndex;
  onSubmitDeliverable: (paymentId: string, deliverableCID: string) => Promise<unknown>;
  onClaimPayment: (paymentId: string) => Promise<unknown>;
  onSlashPayer: (paymentId: string) => Promise<unknown>;
  onExecuteGuarantee: (paymentId: string) => Promise<unknown>;
  onOpenDetail: (payment: PaymentRecord) => void;
  onSelectPaymentForLog: (paymentId: string) => void;
}

export const ProviderDashboard: React.FC<ProviderDashboardProps> = ({
  account,
  payments,
  index,
  onSubmitDeliverable,
  onClaimPayment,
  onSlashPayer,
  onExecuteGuarantee,
  onOpenDetail,
  onSelectPaymentForLog,
}) => {
  const [onlyMine, setOnlyMine] = useState<boolean>(true);
  const [draftCids, setDraftCids] = useState<Record<string, string>>({});
  const [openPortalId, setOpenPortalId] = useState<string | null>(null);

  // Mis cobros, y también los cobros de terceros que respaldan una deuda a mi favor (puedo penalizarlos)
  const relevant = (p: PaymentRecord) => isBeneficiary(p, account) || isLinkedCreditor(p, index, account);
  const visiblePayments = payments.filter((p) => !onlyMine || !account || relevant(p));
  const mineOpen = payments.filter((p) => account && isBeneficiary(p, account) && !p.claimed);

  const claimableEth = mineOpen
    .filter((p) => !claimProblem(p, index, account))
    .reduce((acc, p) => acc + (parseFloat(p.amountEth) || 0), 0);

  const handleSendDeliverable = async (paymentId: string) => {
    const cid = draftCids[paymentId]?.trim();
    if (!cid) return;
    try {
      await onSubmitDeliverable(paymentId, cid);
      setOpenPortalId(null);
    } catch {
      // el error ya se muestra en el banner global
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Cobros abiertos</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900">{mineOpen.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Disponible para cobrar</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-600">{claimableEth.toFixed(4)} ETH</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Entregables registrados</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-sky-600">
            {mineOpen.filter((p) => Boolean(p.deliverableCID)).length}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">Mis cobros como proveedor</h2>
          <p className="text-xs text-slate-500">
            Registra entregables, cobra cuando corresponda y, si el cliente no paga a tiempo, penalízalo o ejecuta la garantía.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOnlyMine(!onlyMine)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            onlyMine
              ? 'border-sky-500/40 bg-sky-500/10 text-sky-700'
              : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
          }`}
        >
          <Filter className="h-3.5 w-3.5" />
          <span>{onlyMine ? 'Solo mis cobros' : 'Todos los pagos'}</span>
        </button>
      </div>

      <div className="space-y-4">
        {visiblePayments.map((payment) => {
          const mine = isBeneficiary(payment, account);
          const asLinkedCreditor = !mine && isLinkedCreditor(payment, index, account);
          const claimBlock = mine ? claimProblem(payment, index, account) : 'No eres el beneficiario.';
          const slashable = canSlash(payment, index, account);
          const guaranteeExecutable = canExecuteGuarantee(payment, account);
          const canDeliver = mine && !payment.claimed && !payment.approved;
          const isPortalOpen = openPortalId === payment.id;
          const draftCid = draftCids[payment.id] ?? '';

          return (
            <div
              key={payment.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-md transition hover:border-slate-300"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(payment)}
                      className="font-mono text-sm font-bold text-slate-900 hover:text-sky-700"
                      title="Ver todos los datos del pago"
                    >
                      Pago {payment.shortId}
                    </button>
                    <StatusBadge payment={payment} />
                    {asLinkedCreditor && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700">
                        <Link2 className="h-3 w-3" /> Respalda una deuda a tu favor
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-slate-500">
                    Cliente: <span className="text-slate-800">{shortAddress(payment.debtor)}</span>
                    {!mine && (
                      <>
                        {' '}· Beneficiario: <span className="text-slate-800">{shortAddress(payment.beneficiary)}</span>
                      </>
                    )}
                  </p>
                </div>
                <div className="text-right">
                  <div className="font-mono text-lg font-bold text-sky-600">
                    {payment.payedEth} / {payment.amountEth} ETH
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Vence: {new Date(payment.dueTime * 1000).toLocaleString('es-ES')}
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Acuerdo</span>
                    <a
                      href={getIpfsGatewayUrl(payment.agreementCID)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-600 hover:underline"
                    >
                      <span>Abrir</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <p className="mt-1 truncate font-mono text-slate-800">{payment.agreementCID}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Entregable registrado</span>
                    {payment.deliverableCID && (
                      <a
                        href={getIpfsGatewayUrl(payment.deliverableCID)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 hover:underline"
                      >
                        <span>Abrir</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <p className="mt-1 truncate font-mono text-slate-800">
                    {payment.deliverableCID || 'Pendiente (submitDeliverable)'}
                  </p>
                </div>
              </div>

              <PaymentRelations payment={payment} index={index} />

              {canDeliver && isPortalOpen && (
                <div className="mt-4 rounded-xl border border-sky-500/30 bg-slate-50 p-4">
                  <IPFSManager
                    label="Entregable del hito (deliverableCID)"
                    helperText="Sube la evidencia a tu nodo Kubo local (127.0.0.1:5001) y regístrala en el contrato. Puedes reemplazarla mientras no esté aprobada."
                    currentCid={draftCid}
                    onCidGenerated={(cid) => setDraftCids((prev) => ({ ...prev, [payment.id]: cid }))}
                    accentColor="sky"
                  />
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      disabled={!draftCid.trim()}
                      onClick={() => handleSendDeliverable(payment.id)}
                      className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-sky-500 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Registrar entregable</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  {canDeliver && (
                    <ActionButton
                      onClick={() => setOpenPortalId(isPortalOpen ? null : payment.id)}
                      icon={<Upload className="h-3.5 w-3.5 text-sky-600" />}
                      label={isPortalOpen ? 'Ocultar entrega' : payment.deliverableCID ? 'Reemplazar entregable' : 'Entregar'}
                    />
                  )}
                  <ActionButton
                    onClick={() => onOpenDetail(payment)}
                    icon={<Info className="h-3.5 w-3.5 text-sky-600" />}
                    label="Detalle"
                  />
                  <ActionButton
                    onClick={() => onSelectPaymentForLog(payment.id)}
                    icon={<Filter className="h-3.5 w-3.5" />}
                    label="Ver en el log"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {slashable && (
                    <ActionButton
                      tone="rose"
                      onClick={() => onSlashPayer(payment.id).catch(() => undefined)}
                      icon={<Flame className="h-3.5 w-3.5" />}
                      label="Penalizar deudor"
                      title="slashPayer: penaliza al deudor y, si hay garantía, te la transfiere"
                    />
                  )}
                  {guaranteeExecutable && (
                    <ActionButton
                      tone="amber"
                      onClick={() => onExecuteGuarantee(payment.id).catch(() => undefined)}
                      icon={<ShieldCheck className="h-3.5 w-3.5" />}
                      label={`Ejecutar garantía (${payment.guarantorAmountEth} ETH)`}
                      title="executeGuarantee: cobra el depósito del garante sin penalizar al deudor"
                    />
                  )}
                  {mine &&
                    (payment.claimed ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                        <CheckCircle2 className="h-4 w-4" /> Cobrado
                      </span>
                    ) : (
                      <ActionButton
                        tone="primary"
                        disabled={!!claimBlock}
                        title={claimBlock ?? 'claim: transfiere los fondos a tu cuenta'}
                        onClick={() => onClaimPayment(payment.id).catch(() => undefined)}
                        icon={<Coins className="h-4 w-4" />}
                        label={`Cobrar ${payment.amountEth} ETH`}
                      />
                    ))}
                </div>
              </div>
              {mine && !payment.claimed && claimBlock && (
                <p className="mt-2 text-right text-[11px] text-slate-500">Para cobrar: {claimBlock}</p>
              )}
            </div>
          );
        })}

        {visiblePayments.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-8 text-center text-sm text-slate-700">
            {account ? 'No hay cobros para este filtro.' : 'Conecta MetaMask para ver tus cobros.'}
          </div>
        )}
      </div>
    </div>
  );
};
