import { ethers } from 'ethers';
import { IpfsLogEntry, PaymentRecord } from '../types/payment';

/**
 * Reglas de negocio del contrato DelayPayment (rama tutelado) replicadas en el frontend
 * para habilitar cada acción solo cuando el contrato la aceptaría.
 * Cada función indica entre paréntesis la condición equivalente en Solidity.
 */

const BN = ethers.BigNumber;
export const ZERO_ADDRESS = ethers.constants.AddressZero;

export type PaymentIndex = Map<string, PaymentRecord>;

export const nowSec = () => Math.floor(Date.now() / 1000);

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export const isLinkedDebt = (p: PaymentRecord) => p.paidWithPaymentId !== '0';
export const isPledgedReceivable = (p: PaymentRecord) => p.paysPaymentId !== '0';
export const hasGuarantor = (p: PaymentRecord) => p.guarantor !== ZERO_ADDRESS;
export const hasDeliverable = (p: PaymentRecord) => p.deliverableCID.length > 0;
export const isFullyPaid = (p: PaymentRecord) => BN.from(p.payedWei).gte(p.amountWei);
export const guaranteeLocked = (p: PaymentRecord) => BN.from(p.guarantorAmountWei).gt(0);

export const remainingWei = (p: PaymentRecord) => {
  const r = BN.from(p.amountWei).sub(p.payedWei);
  return r.lt(0) ? BN.from(0) : r;
};

export const isDebtor = (p: PaymentRecord, acct: string) => same(p.debtor, acct);
export const isBeneficiary = (p: PaymentRecord, acct: string) => same(p.beneficiary, acct);
export const isGuarantorOf = (p: PaymentRecord, acct: string) => same(p.guarantor, acct);

/** El acreedor final: si p salda otra deuda, el beneficiario de esa deuda (solo informativo). */
export const isLinkedCreditor = (p: PaymentRecord, idx: PaymentIndex, acct: string) =>
  isPledgedReceivable(p) && same(idx.get(p.paysPaymentId)?.beneficiary, acct);

/** pay(): deudor, no cobrado, no vinculado, saldo pendiente. */
export const canFund = (p: PaymentRecord, acct: string) =>
  isDebtor(p, acct) && !p.claimed && !isLinkedDebt(p) && !isFullyPaid(p);

/** approvePayment(): deudor, con entregable, sin disputa ni aprobación previa. */
export const canApprove = (p: PaymentRecord, acct: string) =>
  isDebtor(p, acct) && !p.claimed && !p.disputed && !p.approved && hasDeliverable(p);

/** splitAndApproveMilestone(): como approve + sin vínculos de cruce. */
export const canSplitApprove = (p: PaymentRecord, acct: string) =>
  canApprove(p, acct) && !isLinkedDebt(p) && !isPledgedReceivable(p);

/** msg.value mínimo para splitAndApproveMilestone(_amount): lo que falte sobre lo ya depositado. */
export const splitValueNeeded = (p: PaymentRecord, amountWei: ethers.BigNumber) => {
  const missing = amountWei.sub(p.payedWei);
  return missing.lt(0) ? BN.from(0) : missing;
};

/** Fondos efectivos de una deuda: lo depositado + lo depositado en la cuenta a cobrar vinculada. */
export const effectivePayedWei = (p: PaymentRecord, idx: PaymentIndex) => {
  const linked = isLinkedDebt(p) ? idx.get(p.paidWithPaymentId) : undefined;
  return BN.from(p.payedWei).add(linked ? linked.payedWei : 0);
};

/** disputePayment(): deudor, con entregable, sin aprobar ni disputar. */
export const canDispute = (p: PaymentRecord, acct: string) =>
  isDebtor(p, acct) && !p.claimed && !p.disputed && !p.approved && hasDeliverable(p);

/** msg.value que hay que enviar para poder disputar (la disputa exige fondeo completo). */
export const disputeValueNeeded = (p: PaymentRecord, idx: PaymentIndex) => {
  if (isLinkedDebt(p)) return BN.from(0); // con vínculo, el contrato no admite msg.value
  return remainingWei(p);
};

/** Con vínculo no se puede enviar ETH: la disputa solo es posible si ya está cubierta. */
export const disputeBlockedByLink = (p: PaymentRecord, idx: PaymentIndex) =>
  isLinkedDebt(p) && effectivePayedWei(p, idx).lt(p.amountWei);

/** undisputePayment(): deudor y en disputa. */
export const canUndispute = (p: PaymentRecord, acct: string) =>
  isDebtor(p, acct) && !p.claimed && p.disputed;

/**
 * payWithPayment(_withId = receivable, _paymentId = debt).
 * Devuelve null si es válido o el motivo por el que el contrato lo rechazaría.
 */
export const crossPayProblem = (
  receivable: PaymentRecord,
  debt: PaymentRecord,
  acct: string,
  now = nowSec()
): string | null => {
  if (receivable.id === debt.id) return 'Es el mismo pago.';
  if (!isDebtor(debt, acct)) return 'No eres el deudor de esta deuda.';
  if (!isBeneficiary(receivable, acct)) return 'No eres el beneficiario de ese cobro.';
  if (debt.claimed || receivable.claimed) return 'Uno de los pagos ya fue cobrado.';
  // El contrato solo rechaza el cobro en disputa (_with.disputed); la deuda puede estarlo.
  if (receivable.disputed) return 'Ese cobro está en disputa.';
  if (isLinkedDebt(debt)) return 'La deuda ya está vinculada.';
  if (isPledgedReceivable(receivable)) return 'Ese cobro ya respalda otra deuda.';
  if (isFullyPaid(debt)) return 'La deuda ya está pagada.';
  const inTime = receivable.dueTime >= now && receivable.dueTime <= debt.dueTime;
  if (!inTime && !isFullyPaid(receivable)) {
    return 'El cobro debe vencer antes que la deuda (y no estar vencido), o estar pagado por completo.';
  }
  if (BN.from(receivable.amountWei).lt(remainingWei(debt))) {
    return 'El monto del cobro no alcanza para cubrir lo que se debe.';
  }
  return null;
};

/** claim(): beneficiario, no comprometido, sin disputa, aprobado o vencido con entregable, y con fondos. */
export const claimProblem = (
  p: PaymentRecord,
  idx: PaymentIndex,
  acct: string,
  now = nowSec()
): string | null => {
  if (p.claimed) return 'Ya cobrado.';
  if (!isBeneficiary(p, acct)) return 'No eres el beneficiario.';
  if (isPledgedReceivable(p)) return 'Este cobro respalda otra deuda: lo cobra el acreedor de esa deuda.';
  if (p.disputed) return 'El pago está en disputa.';
  const matured = p.dueTime <= now;
  if (!(p.approved || (matured && hasDeliverable(p)))) {
    return matured ? 'Falta registrar el entregable.' : 'Requiere aprobación del cliente o esperar al vencimiento.';
  }
  if (!isLinkedDebt(p)) {
    return isFullyPaid(p) ? null : 'El cliente aún no fondeó el pago por completo.';
  }
  const linked = idx.get(p.paidWithPaymentId);
  if (!linked) return 'No se encontró el pago vinculado.';
  if (linked.claimed) return 'El pago vinculado ya fue cobrado.';
  if (linked.disputed) return 'El pago vinculado está en disputa.';
  if (!isFullyPaid(linked)) return 'El pago vinculado aún no está fondeado por completo.';
  const linkedMatured = linked.dueTime <= now;
  if (!(linked.approved || (linkedMatured && hasDeliverable(linked)))) {
    return 'El pago vinculado aún no está aprobado ni vencido con entregable.';
  }
  if (effectivePayedWei(p, idx).lt(p.amountWei)) return 'Fondos insuficientes entre ambos pagos.';
  return null;
};

/** slashPayer(): solo el beneficiario (isBeneficiary), vencido estrictamente, impago, con entregable. */
export const canSlash = (p: PaymentRecord, _idx: PaymentIndex, acct: string, now = nowSec()) =>
  !p.claimed &&
  isBeneficiary(p, acct) &&
  !isLinkedDebt(p) &&
  !p.wasSlashed &&
  !isFullyPaid(p) &&
  p.dueTime < now &&
  !p.disputed &&
  hasDeliverable(p);

/** executeGuarantee(): beneficiario, vencido, impago, con entregable y garantía depositada. */
export const canExecuteGuarantee = (p: PaymentRecord, acct: string, now = nowSec()) =>
  !p.claimed &&
  isBeneficiary(p, acct) &&
  !isLinkedDebt(p) &&
  !isFullyPaid(p) &&
  p.dueTime < now &&
  !p.disputed &&
  hasDeliverable(p) &&
  hasGuarantor(p) &&
  guaranteeLocked(p);

/** addGuarantor(): pago abierto, antes del vencimiento, sin garante; el beneficiario no puede garantizar. */
export const guarantorProblem = (p: PaymentRecord, acct: string, now = nowSec()): string | null => {
  if (p.claimed) return 'El pago ya fue cobrado.';
  if (p.disputed || isFullyPaid(p)) return 'El pago ya está saldado o en disputa.';
  if (p.approved) return 'El pago ya está aprobado.';
  if (isLinkedDebt(p)) return 'La deuda ya está cubierta por un cruce.';
  if (now >= p.dueTime) return 'El pago ya venció.';
  if (hasGuarantor(p)) return 'El pago ya tiene garante.';
  if (isBeneficiary(p, acct)) return 'El beneficiario no puede ser garante.';
  return null;
};

/** withdrawGuarantee(): garante con fondos y deuda resuelta (penalizada, pagada o cubierta). */
export const canWithdrawGuarantee = (p: PaymentRecord, acct: string) =>
  isGuarantorOf(p, acct) &&
  guaranteeLocked(p) &&
  (p.wasSlashed || isFullyPaid(p) || isLinkedDebt(p));

export type PaymentStatus =
  | 'claimed'
  | 'disputed'
  | 'linked'
  | 'pledged'
  | 'slashed'
  | 'approved'
  | 'review'
  | 'overdue'
  | 'awaiting';

export const paymentStatus = (p: PaymentRecord, now = nowSec()): PaymentStatus => {
  if (p.claimed) return 'claimed';
  if (p.disputed) return 'disputed';
  if (p.wasSlashed) return 'slashed';
  if (isLinkedDebt(p)) return 'linked';
  if (isPledgedReceivable(p)) return 'pledged';
  if (p.approved) return 'approved';
  if (p.dueTime < now && !isFullyPaid(p)) return 'overdue';
  if (hasDeliverable(p)) return 'review';
  return 'awaiting';
};

export const STATUS_LABEL: Record<PaymentStatus, string> = {
  claimed: 'Cobrado',
  disputed: 'En disputa',
  linked: 'Cubierto por cruce',
  pledged: 'Respalda otra deuda',
  slashed: 'Deudor penalizado',
  approved: 'Aprobado',
  review: 'Entregable en revisión',
  overdue: 'Vencido impago',
  awaiting: 'Esperando entregable',
};

export const buildIndex = (list: PaymentRecord[]): PaymentIndex =>
  new Map(list.map((p) => [p.id, p]));

export const formatShortId = (id: string): string => {
  if (!id || id === '0') return '—';
  if (id.length <= 8) return `#${id}`;
  return `#${id.slice(0, 6)}…${id.slice(-4)}`;
};

export const shortAddress = (a: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');

// ---------------------------------------------------------------------------
// Garante designado (acuerdo off-chain registrado en el log IPFS)
// ---------------------------------------------------------------------------

/**
 * Garante designado de cada pago según el log IPFS: la entrada GUARANTOR_DESIGNATED
 * más reciente firmada por el deudor de ese pago. Las designaciones de otras cuentas se ignoran.
 */
export const designationsFromLog = (
  entries: IpfsLogEntry[],
  payments: PaymentRecord[]
): Map<string, string> => {
  const debtorOf = new Map(payments.map((p) => [p.id, p.debtor]));
  const latest = new Map<string, IpfsLogEntry>();
  for (const e of entries) {
    if (e.type !== 'GUARANTOR_DESIGNATED' || !e.designatedGuarantor) continue;
    if (!ethers.utils.isAddress(e.designatedGuarantor)) continue;
    if (!same(e.author, debtorOf.get(e.paymentId))) continue;
    const prev = latest.get(e.paymentId);
    if (!prev || e.timestamp > prev.timestamp) latest.set(e.paymentId, e);
  }
  return new Map(Array.from(latest, ([id, e]) => [id, ethers.utils.getAddress(e.designatedGuarantor!)]));
};

/** El deudor designó un garante que todavía no depositó (y nadie más ocupó el lugar). */
export const designationPending = (p: PaymentRecord) => !!p.designatedGuarantor && !hasGuarantor(p);

/** Invitación abierta para `acct`: lo designaron y aún puede llamar a addGuarantor. */
export const isInvitedGuarantor = (p: PaymentRecord, acct: string) =>
  designationPending(p) && same(p.designatedGuarantor, acct) && !guarantorProblem(p, acct);

/** El lugar de garante está reservado para otra cuenta (el contrato no lo impide, la dApp sí). */
export const reservedForOther = (p: PaymentRecord, acct: string) =>
  designationPending(p) && !same(p.designatedGuarantor, acct);

/** El garante que depositó no es el que designó el deudor. */
export const guarantorDiffersFromDesignated = (p: PaymentRecord) =>
  !!p.designatedGuarantor && hasGuarantor(p) && !same(p.guarantor, p.designatedGuarantor);
