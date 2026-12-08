import React, { useState } from 'react';
import { ShieldCheck, Search, Undo2, Info, Filter, MailOpen, Lock } from 'lucide-react';
import { PaymentRecord } from '../types/payment';
import {
  PaymentIndex,
  canWithdrawGuarantee,
  guaranteeLocked,
  guarantorProblem,
  isGuarantorOf,
  isInvitedGuarantor,
  reservedForOther,
  shortAddress,
} from '../utils/paymentRules';
import { ActionButton, PaymentRelations, StatusBadge } from './PaymentBadges';

interface GuarantorDashboardProps {
  account: string;
  payments: PaymentRecord[];
  index: PaymentIndex;
  onOpenGuaranteeModal: (payment: PaymentRecord) => void;
  onWithdrawGuarantee: (paymentId: string) => Promise<unknown>;
  onOpenDetail: (payment: PaymentRecord) => void;
  onSelectPaymentForLog: (paymentId: string) => void;
}

const Card: React.FC<{ payment: PaymentRecord; index: PaymentIndex; children: React.ReactNode; onOpenDetail: () => void }> = ({
  payment,
  index,
  children,
  onOpenDetail,
}) => (
  <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 transition hover:border-slate-300">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenDetail}
            className="font-mono text-sm font-bold text-slate-900 hover:text-emerald-700"
          >
            Pago {payment.shortId}
          </button>
          <StatusBadge payment={payment} />
        </div>
        <p className="mt-0.5 font-mono text-xs text-slate-500">
          Deudor <span className="text-slate-800">{shortAddress(payment.debtor)}</span> → Beneficiario{' '}
          <span className="text-slate-800">{shortAddress(payment.beneficiary)}</span>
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
    <PaymentRelations payment={payment} index={index} />
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">{children}</div>
  </div>
);

/**
 * Vista del garante: respaldar pagos abiertos con un depósito (addGuarantor)
 * y recuperarlo cuando la deuda se resuelve (withdrawGuarantee).
 */
export const GuarantorDashboard: React.FC<GuarantorDashboardProps> = ({
  account,
  payments,
  index,
  onOpenGuaranteeModal,
  onWithdrawGuarantee,
  onOpenDetail,
  onSelectPaymentForLog,
}) => {
  const [search, setSearch] = useState<string>('');

  const myGuarantees = payments.filter((p) => account && isGuarantorOf(p, account));
  const lockedEth = myGuarantees
    .filter(guaranteeLocked)
    .reduce((acc, p) => acc + (parseFloat(p.guarantorAmountEth) || 0), 0);
  const withdrawable = myGuarantees.filter((p) => canWithdrawGuarantee(p, account));

  // Invitaciones: el deudor me designó como garante y aún puedo depositar.
  const invitations = payments.filter((p) => account && isInvitedGuarantor(p, account));

  const term = search.trim().toLowerCase();
  const openToGuarantee = payments.filter(
    (p) =>
      !guarantorProblem(p, account) &&
      !invitations.includes(p) &&
      (!term || p.id.includes(term) || p.debtor.toLowerCase().includes(term) || p.beneficiary.toLowerCase().includes(term))
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Pagos que garantizo</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900">{myGuarantees.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Depositado como garantía</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-700">{lockedEth.toFixed(4)} ETH</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
          <span className="text-xs font-medium text-slate-500">Garantías recuperables</span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-600">{withdrawable.length}</div>
        </div>
      </div>

      {/* Invitaciones del deudor */}
      {invitations.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <MailOpen className="h-4 w-4 text-amber-600" />
              Te invitaron a garantizar
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                {invitations.length}
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              El deudor te designó como garante al crear el pago. Tu lugar queda confirmado cuando depositas la garantía.
            </p>
          </div>
          {invitations.map((p) => (
            <div key={p.id} className="rounded-2xl ring-2 ring-amber-300 ring-offset-2 ring-offset-transparent">
              <Card payment={p} index={index} onOpenDetail={() => onOpenDetail(p)}>
                <ActionButton
                  onClick={() => onOpenDetail(p)}
                  icon={<Info className="h-3.5 w-3.5 text-emerald-600" />}
                  label="Detalle"
                />
                <ActionButton
                  tone="amber"
                  onClick={() => onOpenGuaranteeModal(p)}
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  label="Aceptar y depositar"
                />
              </Card>
            </div>
          ))}
        </section>
      )}

      {/* Mis garantías */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Mis garantías</h2>
          <p className="text-xs text-slate-500">
            Si el deudor paga o cubre la deuda, recuperas tu depósito. Si no paga a tiempo, el beneficiario puede quedárselo.
          </p>
        </div>
        {myGuarantees.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 text-center text-sm text-slate-500">
            {account ? 'Todavía no garantizas ningún pago.' : 'Conecta MetaMask para ver tus garantías.'}
          </div>
        ) : (
          myGuarantees.map((p) => (
            <Card key={p.id} payment={p} index={index} onOpenDetail={() => onOpenDetail(p)}>
              <ActionButton
                onClick={() => onSelectPaymentForLog(p.id)}
                icon={<Filter className="h-3.5 w-3.5" />}
                label="Ver en el log"
              />
              <ActionButton
                tone="emerald"
                disabled={!canWithdrawGuarantee(p, account)}
                title={
                  canWithdrawGuarantee(p, account)
                    ? 'withdrawGuarantee: devuelve tu depósito'
                    : guaranteeLocked(p)
                    ? 'Disponible cuando la deuda esté pagada, cubierta por un cruce o penalizada'
                    : 'No queda depósito: ya se retiró o se ejecutó'
                }
                onClick={() => onWithdrawGuarantee(p.id).catch(() => undefined)}
                icon={<Undo2 className="h-3.5 w-3.5" />}
                label={guaranteeLocked(p) ? `Retirar ${p.guarantorAmountEth} ETH` : 'Sin depósito'}
              />
            </Card>
          ))
        )}
      </section>

      {/* Pagos abiertos a garantía */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Pagos que puedes garantizar</h2>
            <p className="text-xs text-slate-500">
              Pagos abiertos, sin garante, antes de su vencimiento y de los que no eres beneficiario.
            </p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="search"
              aria-label="Buscar pago por ID o dirección"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ID o dirección"
              className="w-64 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>
        {openToGuarantee.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 text-center text-sm text-slate-500">
            No hay pagos disponibles para garantizar.
          </div>
        ) : (
          openToGuarantee.map((p) => (
            <Card key={p.id} payment={p} index={index} onOpenDetail={() => onOpenDetail(p)}>
              <ActionButton
                onClick={() => onOpenDetail(p)}
                icon={<Info className="h-3.5 w-3.5 text-emerald-600" />}
                label="Detalle"
              />
              {reservedForOther(p, account) ? (
                <ActionButton
                  disabled
                  onClick={() => undefined}
                  title="El deudor designó a otra cuenta como garante de este pago"
                  icon={<Lock className="h-3.5 w-3.5" />}
                  label="Reservado"
                />
              ) : (
                <ActionButton
                  tone="primary"
                  onClick={() => onOpenGuaranteeModal(p)}
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  label="Garantizar"
                />
              )}
            </Card>
          ))
        )}
      </section>
    </div>
  );
};
