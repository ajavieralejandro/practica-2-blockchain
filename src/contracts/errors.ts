import { ethers } from 'ethers';
import { abis } from './index';

const iface = new ethers.utils.Interface(abis.delayedPayment as any);

const fmtEth = (v: ethers.BigNumber) => `${ethers.utils.formatEther(v)} ETH`;
const shortId = (v: ethers.BigNumber) => {
  const s = v.toString();
  return s.length <= 8 ? `#${s}` : `#${s.slice(0, 6)}…${s.slice(-4)}`;
};
const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Mensaje en castellano para cada error personalizado de PaymentErrors. */
function describe(name: string, a: ethers.utils.Result): string {
  switch (name) {
    case 'OverpaymentError':
      return `El monto ${fmtEth(a[0])} supera lo adeudado (${fmtEth(a[1])}).`;
    case 'UnderpaymentError':
      return `Fondos insuficientes: se necesitan ${fmtEth(a[0])} y el pago usado solo cubre ${fmtEth(a[1])}.`;
    case 'UnmaturedPayment':
      return `El pago todavía no venció (vence el ${new Date(a[0].toNumber() * 1000).toLocaleString('es-ES')}).`;
    case 'Unpayed':
      return `El pago ${shortId(a[0])} no está fondeado por completo.`;
    case 'Payed':
      return `El pago ${shortId(a[0])} ya está pagado por completo.`;
    case 'SlashedDebtor':
      return `La cuenta ${shortAddr(a[0])} está penalizada y no puede crear pagos hasta saldar sus deudas.`;
    case 'NotBeneficiary':
      return `Tu cuenta no es la beneficiaria del pago ${shortId(a[1])}.`;
    case 'NotYourDebt':
      return `Tu cuenta no es la deudora del pago ${shortId(a[1])}.`;
    case 'DeliverableMissing':
      return `El pago ${shortId(a[0])} no tiene entregable registrado.`;
    case 'DisputedPayment':
      return `El pago ${shortId(a[0])} está en disputa.`;
    case 'NotInTime':
      return 'La fecha de vencimiento no es válida (ya pasó).';
    case 'PaymentNotFound':
      return `El pago ${shortId(a[0])} no existe.`;
    case 'AlreadyClaimed':
      return `El pago ${shortId(a[0])} ya fue cobrado.`;
    case 'InvalidAmount':
      return 'El monto debe ser mayor que 0.';
    case 'InvalidBeneficiary':
      return 'Beneficiario inválido (no puede ser la dirección 0 ni tu propia cuenta).';
    case 'InvalidCID':
      return 'El CID de IPFS está vacío.';
    case 'AlreadySlashed':
      return `El pago ${shortId(a[0])} ya fue penalizado (o está penalizado y solo admite aprobar el 100%).`;
    case 'AlreadyApproved':
      return `El pago ${shortId(a[0])} ya está aprobado.`;
    case 'NotDisputed':
      return `El pago ${shortId(a[0])} no está en disputa.`;
    case 'SamePayment':
      return 'No se puede saldar un pago consigo mismo.';
    case 'PaymentAlreadyLinked':
      return `El pago ${shortId(a[0])} ya está vinculado a un cruce de deudas.`;
    case 'PaymentNotEligibleForCrossPay':
      return `El pago ${shortId(a[0])} no es elegible para saldar deudas (debe vencer a tiempo o estar pagado por completo).`;
    case 'GuarantorAlreadyAssigned':
      return `El pago ${shortId(a[0])} ya tiene garante.`;
    case 'InvalidGuarantor':
      return 'El beneficiario no puede ser garante de su propio cobro.';
    case 'NoGuarantor':
      return `El pago ${shortId(a[0])} no tiene garante.`;
    case 'PaymentAlreadySettled':
      return 'El pago ya está saldado o en disputa: no admite garante.';
    case 'ZeroGuaranteeAmount':
      return 'No hay garantía depositada (o el monto es 0).';
    case 'NotGuarantor':
      return `Tu cuenta no es la garante del pago ${shortId(a[1])}.`;
    case 'GuaranteeNotRefundable':
      return `La garantía del pago ${shortId(a[0])} aún no se puede retirar: la deuda sigue abierta.`;
    default:
      return name;
  }
}

/** Busca recursivamente datos de revert (0x + selector) dentro del error de ethers/MetaMask. */
function findRevertData(err: unknown, depth = 0): string[] {
  if (!err || depth > 6) return [];
  const found: string[] = [];
  if (typeof err === 'string') {
    if (/^0x[0-9a-fA-F]{8,}$/.test(err)) found.push(err);
    // MetaMask a veces incrusta el JSON-RPC como texto
    const m = err.match(/0x[0-9a-fA-F]{8,}/g);
    if (m) found.push(...m);
    return found;
  }
  if (typeof err === 'object') {
    for (const key of ['data', 'error', 'originalError', 'body', 'message', 'reason', 'cause']) {
      const v = (err as any)[key];
      if (v !== undefined) {
        if (key === 'body' && typeof v === 'string') {
          try {
            found.push(...findRevertData(JSON.parse(v), depth + 1));
          } catch {
            // continuar
          }
        } else {
          found.push(...findRevertData(v, depth + 1));
        }
      }
    }
  }
  return found;
}

/**
 * Convierte cualquier error de una transacción en un mensaje legible:
 * errores personalizados del contrato, rechazo en MetaMask o el mensaje original.
 */
export function describeTxError(err: any, fallback: string): string {
  if (err?.code === 4001 || err?.code === 'ACTION_REJECTED') {
    return 'Transacción rechazada en MetaMask.';
  }
  for (const data of findRevertData(err)) {
    try {
      const parsed = iface.parseError(data);
      return describe(parsed.name, parsed.args);
    } catch {
      // no era un error del contrato
    }
  }
  if (err?.code === 'INSUFFICIENT_FUNDS') {
    return 'Saldo insuficiente en tu cuenta para cubrir el monto y el gas.';
  }
  return err?.reason || err?.error?.message || err?.message || fallback;
}
