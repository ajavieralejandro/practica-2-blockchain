import React, { useMemo, useState } from 'react';
import { Loader2, AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useDelayedPayment } from './hooks/useDelayedPayment';
import { Navbar } from './components/Navbar';
import { ClientDashboard } from './components/ClientDashboard';
import { ProviderDashboard } from './components/ProviderDashboard';
import { GuarantorDashboard } from './components/GuarantorDashboard';
import { IpfsActivityTimeline } from './components/IpfsActivityTimeline';
import { SplitApproveModal } from './components/SplitApproveModal';
import { FundPaymentModal } from './components/FundPaymentModal';
import { DisputeModal } from './components/DisputeModal';
import { CrossPayModal } from './components/CrossPayModal';
import { GuaranteeModal } from './components/GuaranteeModal';
import { PaymentDetailModal } from './components/PaymentDetailModal';
import { PaymentRecord } from './types/payment';
import { buildIndex } from './utils/paymentRules';
import { addresses } from './contracts/addresses';

type ModalKind = 'fund' | 'split' | 'dispute' | 'crossPay' | 'guarantee' | 'detail';

export function App() {
  const dp = useDelayedPayment();
  const { account, payments, role, error, setError, txPending, lastTxHash } = dp;
  const index = useMemo(() => buildIndex(payments), [payments]);

  const [modal, setModal] = useState<{ kind: ModalKind; paymentId: string } | null>(null);
  const [logFilterId, setLogFilterId] = useState<string>('ALL');

  // El modal guarda solo el ID: así siempre muestra el estado más reciente del pago
  const open = (kind: ModalKind) => (p: PaymentRecord) => setModal({ kind, paymentId: p.id });
  const close = () => setModal(null);
  const target = modal ? index.get(modal.paymentId) : undefined;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Navbar
        account={account}
        networkName={dp.networkName}
        role={role}
        onRoleChange={dp.setRole}
        contractAddress={dp.contractAddress}
        onContractAddressChange={dp.setContractAddress}
        startBlock={dp.startBlock}
        onStartBlockChange={dp.setStartBlock}
        isContractDeployed={dp.isContractDeployed}
        onConnectWallet={dp.connectWallet}
        onRefresh={dp.refreshPayments}
      />

      {/* Estado de transacciones y errores */}
      <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6 space-y-2">
        {txPending && (
          <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-800">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
            <span>{txPending}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => setError(null)}
              className="rounded p-1 hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {dp.wrongNetwork && account && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span className="flex-1">
              MetaMask está en la red {dp.networkName}, pero el contrato está desplegado en {dp.expectedNetwork}.
            </span>
            <button
              type="button"
              onClick={() => dp.switchToExpectedNetwork()}
              className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-amber-950 hover:bg-amber-300"
            >
              Cambiar a {dp.expectedNetwork}
            </button>
          </div>
        )}

        {!dp.isContractDeployed && account && !dp.wrongNetwork && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              No hay un contrato DelayPayment en {dp.contractAddress} para la red {dp.networkName}. Configura la
              dirección con el engranaje de la barra superior.
            </span>
          </div>
        )}

        {lastTxHash && !txPending && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-700">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>Última transacción confirmada:</span>
            <a
              href={`${addresses.explorerUrl}/tx/${lastTxHash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-emerald-700 underline-offset-2 hover:underline"
            >
              {lastTxHash}
            </a>
          </div>
        )}
      </div>

      <main className="mx-auto flex-1 w-full max-w-7xl px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">
            {role === 'client' && (
              <ClientDashboard
                account={account}
                payments={payments}
                index={index}
                slashedCount={dp.slashedCount}
                onCreatePayment={dp.createPayment}
                onApprove={dp.approvePayment}
                onUndispute={dp.undisputePayment}
                onOpenFundModal={open('fund')}
                onOpenSplitModal={open('split')}
                onOpenDisputeModal={open('dispute')}
                onOpenCrossPayModal={open('crossPay')}
                onOpenDetail={open('detail')}
                onSelectPaymentForLog={setLogFilterId}
              />
            )}
            {role === 'provider' && (
              <ProviderDashboard
                account={account}
                payments={payments}
                index={index}
                onSubmitDeliverable={dp.submitDeliverable}
                onClaimPayment={dp.claimPayment}
                onSlashPayer={dp.slashPayer}
                onExecuteGuarantee={dp.executeGuarantee}
                onOpenDetail={open('detail')}
                onSelectPaymentForLog={setLogFilterId}
              />
            )}
            {role === 'guarantor' && (
              <GuarantorDashboard
                account={account}
                payments={payments}
                index={index}
                onOpenGuaranteeModal={open('guarantee')}
                onWithdrawGuarantee={dp.withdrawGuarantee}
                onOpenDetail={open('detail')}
                onSelectPaymentForLog={setLogFilterId}
              />
            )}
          </div>

          <div className="lg:col-span-4">
            <IpfsActivityTimeline
              account={account}
              role={role}
              payments={payments}
              selectedPaymentId={logFilterId}
              onSelectPaymentId={setLogFilterId}
            />
          </div>
        </div>
      </main>

      {/* Modales: se montan solo con un pago seleccionado */}
      {target && modal?.kind === 'fund' && (
        <FundPaymentModal payment={target} onClose={close} onConfirmFund={dp.fundPayment} />
      )}
      {target && modal?.kind === 'split' && (
        <SplitApproveModal payment={target} onClose={close} onConfirmSplit={dp.splitAndApproveMilestone} />
      )}
      {target && modal?.kind === 'dispute' && (
        <DisputeModal payment={target} index={index} onClose={close} onConfirmDispute={dp.disputePayment} />
      )}
      {target && modal?.kind === 'crossPay' && (
        <CrossPayModal
          debt={target}
          account={account}
          payments={payments}
          onClose={close}
          onConfirm={dp.payWithPayment}
        />
      )}
      {target && modal?.kind === 'guarantee' && (
        <GuaranteeModal payment={target} onClose={close} onConfirm={dp.addGuarantor} />
      )}
      {target && modal?.kind === 'detail' && (
        <PaymentDetailModal
          payment={target}
          index={index}
          contractAddress={dp.contractAddress}
          onClose={close}
        />
      )}
    </div>
  );
}

export default App;
