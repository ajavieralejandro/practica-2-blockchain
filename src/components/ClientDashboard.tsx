import React, { useState } from 'react';
import { ethers } from 'ethers';
import {
  PlusCircle,
  ExternalLink,
  Scissors,
  CheckCircle2,
  Filter,
  ShieldAlert,
  Wallet,
  Gavel,
  Undo2,
  Link2,
  Info,
  Flame,
  ShieldCheck,
} from 'lucide-react';
import { PaymentRecord } from '../types/payment';
import { IPFSManager } from './IPFSManager';
import { getIpfsGatewayUrl } from '../services/ipfsService';
import {
  PaymentIndex,
  canApprove,
  canDispute,
  canFund,
  canSplitApprove,
  canUndispute,
  crossPayProblem,
  isBeneficiary,
  isDebtor,
  isFullyPaid,
  isLinkedDebt,
  shortAddress,
} from '../utils/paymentRules';
import { ActionButton, PaymentRelations, StatusBadge } from './PaymentBadges';

interface ClientDashboardProps {
  account: string;
  payments: PaymentRecord[];
  index: PaymentIndex;
  slashedCount: number;
  onCreatePayment: (params: {
    dueTime: number;
    amountEth: string;
    beneficiary: string;
    agreementCID: string;
    fundImmediately?: boolean;
    designatedGuarantor?: string;
  }) => Promise<unknown>;
  onApprove: (paymentId: string) => Promise<unknown>;
  onUndispute: (paymentId: string) => Promise<unknown>;
  onOpenFundModal: (payment: PaymentRecord) => void;
  onOpenSplitModal: (payment: PaymentRecord) => void;
  onOpenDisputeModal: (payment: PaymentRecord) => void;
  onOpenCrossPayModal: (payment: PaymentRecord) => void;
  onOpenDetail: (payment: PaymentRecord) => void;
  onSelectPaymentForLog: (paymentId: string) => void;
}

export const ClientDashboard: React.FC<ClientDashboardProps> = ({
  account,
  payments,
  index,
  slashedCount,
  onCreatePayment,
  onApprove,
  onUndispute,
  onOpenFundModal,
  onOpenSplitModal,
  onOpenDisputeModal,
  onOpenCrossPayModal,
  onOpenDetail,
  onSelectPaymentForLog,
}) => {
  const [beneficiary, setBeneficiary] = useState<string>('');
  const [amountEth, setAmountEth] = useState<string>('1');
  const [dueDays, setDueDays] = useState<string>('7');
  const [customDateTime, setCustomDateTime] = useState<string>('');
  const [agreementCID, setAgreementCID] = useState<string>('');
  const [fundImmediately, setFundImmediately] = useState<boolean>(true);
  const [withGuarantor, setWithGuarantor] = useState<boolean>(false);
  const [guarantorInput, setGuarantorInput] = useState<string>('');
  const [onlyMyDebts, setOnlyMyDebts] = useState<boolean>(true);
  const [creating, setCreating] = useState<boolean>(false);

  const visiblePayments = payments.filter((p) => !onlyMyDebts || !account || isDebtor(p, account));
  const myOpenDebts = payments.filter((p) => account && isDebtor(p, account) && !p.claimed);

  const escrowTotal = myOpenDebts.reduce((acc, p) => acc + (parseFloat(p.payedEth) || 0), 0);
  const pendingReviews = myOpenDebts.filter((p) => canApprove(p, account)).length;
  const hasReceivables = payments.some((p) => account && isBeneficiary(p, account) && !p.claimed);

  const same = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const guarantorTrim = guarantorInput.trim();
  const guarantorError = !withGuarantor
    ? null
    : !guarantorTrim
    ? 'Indica la dirección del garante.'
    : !ethers.utils.isAddress(guarantorTrim)
    ? 'Dirección no válida.'
    : same(guarantorTrim, beneficiary)
    ? 'El beneficiario no puede ser garante (el contrato lo rechaza).'
    : null;
  const guarantorIsMe = withGuarantor && same(guarantorTrim, account);
  // Con el pago depositado completo, addGuarantor revierte (PaymentAlreadySettled).
  const effectiveFund = fundImmediately && !withGuarantor;

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!beneficiary.trim() || !amountEth || !agreementCID.trim() || guarantorError) return;

    const dueTimestamp = customDateTime
      ? Math.floor(new Date(customDateTime).getTime() / 1000)
      : Math.floor(Date.now() / 1000) + Math.max(1, parseInt(dueDays, 10) || 7) * 86400;

    setCreating(true);
    try {
      await onCreatePayment({
        dueTime: dueTimestamp,
        amountEth,
        beneficiary: beneficiary.trim(),
        agreementCID: agreementCID.trim(),
        fundImmediately: effectiveFund,
        designatedGuarantor: withGuarantor ? guarantorTrim : undefined,
      });
      setAgreementCID('');
      setGuarantorInput('');
      setWithGuarantor(false);
    } catch {
      // el error ya se muestra en el banner global
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {slashedCount > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-800">
          <Flame className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <div className="font-bold">Tu cuenta tiene {slashedCount} pago(s) penalizado(s).</div>
            <div className="mt-0.5 text-rose-800">
              No puedes crear pagos nuevos hasta fondear por completo las deudas penalizadas (pagando, aprobando o disputando). Si la cubres con un cruce, la penalización se levanta cuando se cobre.
            </div>
          </div>
        </div>
      )}

      {/* KPIs del deudor */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Depositado en escrow</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900">{escrowTotal.toFixed(4)} ETH</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Entregables por revisar</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-600">{pendingReviews}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Deudas abiertas</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-600">{myOpenDebts.length}</div>
        </div>
      </div>

      {/* createPayment (+ pay opcional) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg">
        <div className="mb-4 border-b border-slate-200 pb-3.5">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <PlusCircle className="h-4 w-4 text-emerald-600" />
            <span>Crear pago diferido (createPayment)</span>
          </h2>
          <p className="text-xs text-slate-500">
            Registra el compromiso de pago con el acuerdo de servicio guardado en IPFS.
          </p>
        </div>

        <form onSubmit={handleSubmitCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="cp-beneficiary" className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                Proveedor (beneficiario)
              </label>
              <input
                id="cp-beneficiary"
                type="text"
                required
                value={beneficiary}
                onChange={(e) => setBeneficiary(e.target.value)}
                placeholder="0x..."
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cp-amount" className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                Importe (ETH)
              </label>
              <input
                id="cp-amount"
                type="number"
                step="any"
                min="0"
                required
                value={amountEth}
                onChange={(e) => setAmountEth(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cp-due" className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                Vencimiento
              </label>
              <div className="mt-1.5 flex gap-2">
                <select
                  id="cp-due"
                  value={dueDays}
                  onChange={(e) => {
                    setDueDays(e.target.value);
                    setCustomDateTime('');
                  }}
                  className="w-28 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="1">+24 horas</option>
                  <option value="3">+3 días</option>
                  <option value="7">+7 días</option>
                  <option value="14">+14 días</option>
                  <option value="30">+30 días</option>
                </select>
                <input
                  type="datetime-local"
                  aria-label="Fecha de vencimiento personalizada"
                  value={customDateTime}
                  onChange={(e) => setCustomDateTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <IPFSManager
            label="Acuerdo de servicio en IPFS (agreementCID)"
            helperText="Sube el contrato PDF/Markdown a Kubo (127.0.0.1:5001) para obtener el agreementCID."
            currentCid={agreementCID}
            onCidGenerated={(cid) => setAgreementCID(cid)}
            accentColor="emerald"
          />

          {/* Garante designado (opcional) */}
          <div
            className={`rounded-xl border p-4 transition ${
              withGuarantor ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-slate-50/60'
            }`}
          >
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={withGuarantor}
                onChange={(e) => setWithGuarantor(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 bg-white text-amber-500 focus:ring-amber-400"
              />
              <span>
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                  Designar un garante (opcional)
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  La cuenta que elijas recibe la invitación en su vista de Garante y respalda el pago depositando ETH
                  (addGuarantor) antes del vencimiento.
                </span>
              </span>
            </label>

            {withGuarantor && (
              <div className="mt-3 space-y-2 pl-6">
                <input
                  id="cp-guarantor"
                  type="text"
                  aria-label="Dirección del garante"
                  aria-invalid={!!guarantorError}
                  value={guarantorInput}
                  onChange={(e) => setGuarantorInput(e.target.value)}
                  placeholder="0x... dirección del garante"
                  className={`w-full rounded-xl border bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none ${
                    guarantorError && guarantorTrim ? 'border-rose-400 focus:border-rose-500' : 'border-slate-200 focus:border-amber-500'
                  }`}
                />
                {guarantorError && guarantorTrim && <p className="text-xs text-rose-700">{guarantorError}</p>}
                {guarantorIsMe && (
                  <p className="text-xs text-amber-800">
                    Eres tú mismo: el contrato lo permite, pero no aporta el respaldo de un tercero.
                  </p>
                )}
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                  <li>
                    La designación se registra en el log IPFS firmada por ti; el contrato no la guarda. Hasta que el garante
                    deposite, otra cuenta podría ocupar el lugar llamando directamente al contrato.
                  </li>
                  <li>
                    Con garante, el pago se crea sin depositar: si estuviera pagado por completo, el contrato ya no acepta
                    garantías. Podrás fondearlo después con «Fondear».
                  </li>
                </ul>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label
              className={`inline-flex items-center gap-2 text-xs text-slate-700 ${
                withGuarantor ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
              title={withGuarantor ? 'Con garante designado el pago se crea sin depositar' : undefined}
            >
              <input
                type="checkbox"
                checked={effectiveFund}
                disabled={withGuarantor}
                onChange={(e) => setFundImmediately(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 bg-white text-emerald-600 focus:ring-indigo-500"
              />
              <span>Depositar el importe completo al crear (pay)</span>
            </label>

            <button
              type="submit"
              disabled={creating || !agreementCID.trim() || slashedCount > 0 || !!guarantorError}
              title={slashedCount > 0 ? 'Cuenta penalizada: no puede crear pagos' : undefined}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <PlusCircle className="h-4 w-4" />
              <span>
                {creating
                  ? 'Procesando...'
                  : effectiveFund
                  ? `Crear y depositar ${amountEth || '0'} ETH`
                  : `Crear compromiso de ${amountEth || '0'} ETH`}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Mis deudas */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">Mis pagos como deudor</h3>
            <p className="text-xs text-slate-500">
              Fondea, revisa entregables, aprueba total o parcialmente, disputa o salda con un cobro propio.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOnlyMyDebts(!onlyMyDebts)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              onlyMyDebts
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>{onlyMyDebts ? 'Solo mis deudas' : 'Todos los pagos'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {visiblePayments.map((payment) => {
            const mine = isDebtor(payment, account);
            const crossPayAvailable =
              mine &&
              !payment.claimed &&
              !isLinkedDebt(payment) &&
              !isFullyPaid(payment) &&
              hasReceivables &&
              payments.some((r) => !crossPayProblem(r, payment, account));

            return (
              <div
                key={payment.id}
                className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(payment)}
                        className="font-mono text-sm font-bold text-slate-900 hover:text-emerald-700"
                        title="Ver todos los datos del pago"
                      >
                        Pago {payment.shortId}
                      </button>
                      <StatusBadge payment={payment} />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">
                      Beneficiario: <span className="text-slate-800">{shortAddress(payment.beneficiary)}</span>
                      {!mine && (
                        <>
                          {' '}· Deudor: <span className="text-slate-800">{shortAddress(payment.debtor)}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-lg font-bold text-emerald-600">
                      {payment.payedEth} / {payment.amountEth} ETH
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Vence: {new Date(payment.dueTime * 1000).toLocaleString('es-ES')}
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-500">Acuerdo</span>
                      <a
                        href={getIpfsGatewayUrl(payment.agreementCID)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-emerald-600 hover:underline"
                      >
                        <span>Abrir</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-slate-800">{payment.agreementCID}</p>
                  </div>
                  <div
                    className={`rounded-xl border p-3 ${
                      payment.deliverableCID ? 'border-sky-500/30 bg-sky-500/5' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">Entregable del proveedor</span>
                      {payment.deliverableCID ? (
                        <a
                          href={getIpfsGatewayUrl(payment.deliverableCID)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:underline"
                        >
                          <span>Revisar</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-500">Sin envío aún</span>
                      )}
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-slate-800">
                      {payment.deliverableCID || 'El proveedor aún no registró el entregable'}
                    </p>
                  </div>
                </div>

                <PaymentRelations payment={payment} index={index} />

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <ActionButton
                      onClick={() => onOpenDetail(payment)}
                      icon={<Info className="h-3.5 w-3.5 text-emerald-600" />}
                      label="Detalle"
                    />
                    <ActionButton
                      onClick={() => onSelectPaymentForLog(payment.id)}
                      icon={<Filter className="h-3.5 w-3.5" />}
                      label="Ver en el log"
                    />
                  </div>

                  {mine && !payment.claimed && (
                    <div className="flex flex-wrap items-center gap-2">
                      {canFund(payment, account) && (
                        <ActionButton
                          tone="emerald"
                          onClick={() => onOpenFundModal(payment)}
                          icon={<Wallet className="h-3.5 w-3.5" />}
                          label="Fondear"
                        />
                      )}
                      {crossPayAvailable && (
                        <ActionButton
                          tone="violet"
                          onClick={() => onOpenCrossPayModal(payment)}
                          icon={<Link2 className="h-3.5 w-3.5" />}
                          label="Saldar con un cobro"
                        />
                      )}
                      {canDispute(payment, account) && (
                        <ActionButton
                          tone="rose"
                          onClick={() => onOpenDisputeModal(payment)}
                          icon={<Gavel className="h-3.5 w-3.5" />}
                          label="Disputar"
                        />
                      )}
                      {canUndispute(payment, account) && (
                        <ActionButton
                          tone="amber"
                          onClick={() => onUndispute(payment.id).catch(() => undefined)}
                          icon={<Undo2 className="h-3.5 w-3.5" />}
                          label="Retirar disputa"
                        />
                      )}
                      {canSplitApprove(payment, account) && (
                        <ActionButton
                          tone="emerald"
                          onClick={() => onOpenSplitModal(payment)}
                          icon={<Scissors className="h-3.5 w-3.5" />}
                          label="Aprobar parcial"
                        />
                      )}
                      {canApprove(payment, account) && (
                        <ActionButton
                          tone="primary"
                          onClick={() => onApprove(payment.id).catch(() => undefined)}
                          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          label="Aprobar entregable"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {visiblePayments.length === 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-8 text-center">
              <ShieldAlert className="mx-auto h-8 w-8 text-slate-500" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                {account ? 'No hay pagos para este filtro.' : 'Conecta MetaMask para ver tus pagos.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
