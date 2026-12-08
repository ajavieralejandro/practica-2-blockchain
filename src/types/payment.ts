export type UserRole = 'client' | 'provider' | 'guarantor';

export type ActivityEventType =
  | 'MILESTONE_STARTED'
  | 'PROGRESS_UPDATE'
  | 'DELIVERABLE_SUBMITTED'
  | 'DISPUTE_NOTE'
  | 'GUARANTOR_DESIGNATED';

/**
 * Espejo del struct Payment del contrato DelayPayment (rama tutelado):
 * debtor, beneficiary, amount, payed, dueTime, agreementCID, deliverableCID,
 * approved, disputed, claimed, wasSlashed, paidWithPaymentId, paysPaymentId,
 * guarantor, guarantor_amount.
 */
export interface PaymentRecord {
  id: string; // uint256 en decimal
  shortId: string;
  debtor: string;
  beneficiary: string;
  amountWei: string;
  amountEth: string;
  payedWei: string;
  payedEth: string;
  dueTime: number; // Unix timestamp en segundos
  agreementCID: string;
  deliverableCID: string;
  approved: boolean;
  disputed: boolean;
  claimed: boolean;
  wasSlashed: boolean;
  /** Pago (cuenta a cobrar) que salda esta deuda. '0' = sin vínculo. */
  paidWithPaymentId: string;
  /** Deuda que esta cuenta a cobrar está saldando. '0' = sin vínculo. */
  paysPaymentId: string;
  /** address(0) = sin garante */
  guarantor: string;
  guarantorAmountWei: string;
  guarantorAmountEth: string;
  parentPaymentId?: string;
  /**
   * Garante elegido por el deudor al crear el pago. Es un acuerdo registrado en el
   * log IPFS, no lo exige el contrato: hasta que esa cuenta llame a addGuarantor,
   * cualquier otra podría ocupar el lugar.
   */
  designatedGuarantor?: string;
}

export interface IpfsLogEntry {
  cid: string;
  prevCid?: string;
  paymentId: string;
  type: ActivityEventType;
  author: string;
  role: UserRole;
  message: string;
  cidAttachment?: string;
  txHash?: string;
  /** Solo en GUARANTOR_DESIGNATED: dirección del garante designado. */
  designatedGuarantor?: string;
  timestamp: number;
  persistedOnIpfs?: boolean;
}

export interface IpfsUploadResult {
  cid: string;
  size: number;
  name: string;
  gatewayUrl: string;
  timestamp: number;
}
