import { useState, useEffect, useCallback, useMemo } from 'react';
import { ethers } from 'ethers';
import { DELAYED_PAYMENT_ABI, DEFAULT_CONTRACT_ADDRESS } from '../contracts/DelayedPaymentABI';
import { describeTxError } from '../contracts/errors';
import { ActivityEventType, IpfsLogEntry, PaymentRecord, UserRole } from '../types/payment';
import { ipfsLogService } from '../services/ipfsLogService';
import { addresses } from '../contracts/addresses';
import { designationsFromLog, formatShortId, splitValueNeeded } from '../utils/paymentRules';

declare global {
  interface Window {
    ethereum?: any;
  }
}

// Claves versionadas: así no se reutiliza una dirección local (Anvil) guardada antes del deploy en Sepolia.
const STORAGE_CONTRACT_ADDR_KEY = 'delayed_payment_contract_address_sepolia_v1';
const STORAGE_START_BLOCK_KEY = 'delayed_payment_start_block_sepolia_v1';

/**
 * Realiza una búsqueda binaria para encontrar el bloque exacto en el que
 * fue desplegado el contrato, evitando consultar bloques previos a su existencia.
 */
async function findContractDeploymentBlock(
  provider: ethers.providers.Provider,
  contractAddr: string,
  latestBlock: number
): Promise<number | null> {
  if (latestBlock <= 10000) return 0;

  try {
    const code0 = await provider.getCode(contractAddr, 0);
    if (code0 && code0 !== '0x') return 0;
  } catch {
    // Continuar si el nodo no soporta bloque 0 histórico
  }

  try {
    let low = 0;
    let high = latestBlock;
    let deploymentBlock = latestBlock;

    for (let i = 0; i < 28 && low <= high; i++) {
      const mid = Math.floor((low + high) / 2);
      const code = await provider.getCode(contractAddr, mid);
      if (code && code !== '0x') {
        deploymentBlock = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return deploymentBlock;
  } catch (e) {
    console.warn('Auto-detección de bloque de despliegue no disponible (nodo podado):', e);
    return null;
  }
}

/**
 * Consulta eventos en el contrato dividiendo el rango [fromBlock, toBlock]
 * en bloques de tamaño seguro (máx. 5.000 bloques) para no sobrepasar el límite de 10.000 de MetaMask/RPC.
 */
async function queryFilterChunked(
  contract: ethers.Contract,
  filter: ethers.EventFilter,
  fromBlock: number,
  toBlock: number,
  chunkSize: number = 5000
): Promise<ethers.Event[]> {
  const events: ethers.Event[] = [];
  if (fromBlock > toBlock) return events;

  for (let currentFrom = fromBlock; currentFrom <= toBlock; currentFrom += chunkSize) {
    const currentTo = Math.min(currentFrom + chunkSize - 1, toBlock);
    try {
      const logs = await contract.queryFilter(filter, currentFrom, currentTo);
      events.push(...logs);
    } catch (err: any) {
      console.warn(`Aviso consultando bloques ${currentFrom} a ${currentTo}:`, err);
      if (chunkSize > 1000) {
        const subEvents = await queryFilterChunked(
          contract,
          filter,
          currentFrom,
          currentTo,
          Math.floor(chunkSize / 2)
        );
        events.push(...subEvents);
      }
    }
  }
  return events;
}

/** Convierte la respuesta de payments(id) en un PaymentRecord. */
function toRecord(id: string, p: any, parentPaymentId?: string): PaymentRecord {
  return {
    id,
    shortId: formatShortId(id),
    debtor: p.debtor,
    beneficiary: p.beneficiary,
    amountWei: p.amount.toString(),
    amountEth: ethers.utils.formatEther(p.amount),
    payedWei: p.payed.toString(),
    payedEth: ethers.utils.formatEther(p.payed),
    dueTime: Number(p.dueTime),
    agreementCID: p.agreementCID || '',
    deliverableCID: p.deliverableCID || '',
    approved: Boolean(p.approved),
    disputed: Boolean(p.disputed),
    claimed: Boolean(p.claimed),
    wasSlashed: Boolean(p.wasSlashed),
    paidWithPaymentId: p.paidWithPaymentId.toString(),
    paysPaymentId: p.paysPaymentId.toString(),
    guarantor: p.guarantor,
    guarantorAmountWei: p.guarantor_amount.toString(),
    guarantorAmountEth: ethers.utils.formatEther(p.guarantor_amount),
    parentPaymentId,
  };
}

const networkLabel = (chainId: number, name: string) =>
  chainId === 11155111
    ? 'Sepolia Testnet'
    : chainId === 31337 || chainId === 1337
    ? 'Localhost / Anvil'
    : name;

interface TxLog {
  paymentId: string | ((receipt: ethers.ContractReceipt) => string);
  type: ActivityEventType;
  role: UserRole;
  message: string;
  cidAttachment?: string;
}

export function useDelayedPayment() {
  const [account, setAccount] = useState<string>('');
  const [chainId, setChainId] = useState<number | null>(null);
  const [networkName, setNetworkName] = useState<string>('No conectada');
  const [role, setRole] = useState<UserRole>('client');
  const [contractAddress, setContractAddressState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_CONTRACT_ADDR_KEY) || DEFAULT_CONTRACT_ADDRESS;
  });
  const [startBlock, setStartBlockState] = useState<number>(() => {
    const saved = localStorage.getItem(STORAGE_START_BLOCK_KEY);
    return saved ? parseInt(saved, 10) : addresses.startBlock || 0;
  });
  const [isContractDeployed, setIsContractDeployed] = useState<boolean>(false);
  const [chainPayments, setPayments] = useState<PaymentRecord[]>([]);
  const [logEntries, setLogEntries] = useState<IpfsLogEntry[]>([]);

  // El garante designado vive en el log IPFS: se escucha el log y se cruza con los pagos on-chain.
  useEffect(() => ipfsLogService.subscribe(setLogEntries), []);

  const payments = useMemo<PaymentRecord[]>(() => {
    const designations = designationsFromLog(logEntries, chainPayments);
    return chainPayments.map((p) =>
      designations.has(p.id) ? { ...p, designatedGuarantor: designations.get(p.id) } : p
    );
  }, [chainPayments, logEntries]);
  const [slashedCount, setSlashedCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [txPending, setTxPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const wrongNetwork = chainId !== null && chainId !== addresses.chainId;

  /** Pide a MetaMask cambiar a la red del despliegue (el usuario lo confirma en MetaMask). */
  const switchToExpectedNetwork = async () => {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: ethers.utils.hexValue(addresses.chainId) }],
      });
    } catch (err: any) {
      setError(describeTxError(err, `No se pudo cambiar a la red ${addresses.chainName}.`));
    }
  };

  const setContractAddress = (addr: string) => {
    const trimmed = addr.trim();
    if (trimmed !== contractAddress) {
      localStorage.removeItem(STORAGE_START_BLOCK_KEY);
      setStartBlockState(addresses.startBlock || 0);
    }
    setContractAddressState(trimmed);
    localStorage.setItem(STORAGE_CONTRACT_ADDR_KEY, trimmed);
  };

  const setStartBlock = (blockNum: number) => {
    setStartBlockState(blockNum);
    if (blockNum > 0) {
      localStorage.setItem(STORAGE_START_BLOCK_KEY, blockNum.toString());
    } else {
      localStorage.removeItem(STORAGE_START_BLOCK_KEY);
    }
  };

  /**
   * Lee todos los pagos del contrato: reconstruye los IDs a partir de NewPayment
   * (que también se emite al dividir pagos) y lee el struct completo con payments(id).
   */
  const fetchPaymentsFromChain = useCallback(
    async (userAddr?: string) => {
      const targetUser = userAddr ?? account;
      if (!window.ethereum || !ethers.utils.isAddress(contractAddress)) {
        setIsContractDeployed(false);
        setPayments([]);
        return;
      }

      setLoading(true);
      try {
        const provider = new ethers.providers.Web3Provider(window.ethereum);
        const code = await provider.getCode(contractAddress);

        if (!code || code === '0x') {
          setIsContractDeployed(false);
          setPayments([]);
          return;
        }

        setIsContractDeployed(true);
        const contract = new ethers.Contract(contractAddress, DELAYED_PAYMENT_ABI, provider);
        const latestBlock = await provider.getBlockNumber();

        // Determinar bloque inicial seguro sin exceder el límite de MetaMask
        let fromBlock = 0;
        const savedStartBlock = localStorage.getItem(STORAGE_START_BLOCK_KEY);
        const configuredStartBlock = savedStartBlock
          ? parseInt(savedStartBlock, 10)
          : addresses.startBlock || 0;

        if (configuredStartBlock > 0) {
          fromBlock = configuredStartBlock;
        } else if (latestBlock > 10000) {
          const detected = await findContractDeploymentBlock(provider, contractAddress, latestBlock);
          if (detected !== null && detected >= 0) {
            fromBlock = detected;
            setStartBlockState(fromBlock);
            localStorage.setItem(STORAGE_START_BLOCK_KEY, fromBlock.toString());
          } else {
            // Fallback para nodos podados: acotar a los últimos ~9.900 bloques
            fromBlock = Math.max(0, latestBlock - 9900);
          }
        }

        const ids: string[] = [];
        const seen = new Set<string>();
        const newPaymentLogs = await queryFilterChunked(
          contract,
          contract.filters.NewPayment(),
          fromBlock,
          latestBlock
        );
        for (const log of newPaymentLogs) {
          const idBn: ethers.BigNumber | undefined = log.args?._id;
          if (idBn && !seen.has(idBn.toString())) {
            seen.add(idBn.toString());
            ids.push(idBn.toString());
          }
        }

        // Relación pago original -> sub-pago (divisiones por hito o por cruce de deudas)
        const parentOf = new Map<string, string>();
        try {
          const splitLogs = await queryFilterChunked(
            contract,
            contract.filters.SplitPayment(),
            fromBlock,
            latestBlock
          );
          for (const log of splitLogs) {
            const parent = log.args?._paymentId?.toString();
            const child = log.args?._splittedId?.toString();
            if (parent && child) parentOf.set(child, parent);
          }
        } catch {
          // continuar sin relaciones de división
        }

        const fetched = await Promise.all(
          ids.map(async (id) => {
            try {
              return toRecord(id, await contract.payments(id), parentOf.get(id));
            } catch (itemErr) {
              console.warn('Error leyendo pago individual:', id, itemErr);
              return null;
            }
          })
        );
        setPayments(fetched.filter((p): p is PaymentRecord => p !== null).reverse());

        if (targetUser) {
          const count: ethers.BigNumber = await contract.slashed(targetUser);
          setSlashedCount(count.toNumber());
        }
      } catch (err: any) {
        console.warn('No se pudo sincronizar con el contrato:', err);
        setError(describeTxError(err, 'No se pudo leer el estado del contrato.'));
      } finally {
        setLoading(false);
      }
    },
    [account, contractAddress]
  );

  const connectWallet = useCallback(async () => {
    setError(null);
    if (!window.ethereum) {
      setError('MetaMask no detectado. Instala la extensión MetaMask en tu navegador.');
      return;
    }

    try {
      const provider = new ethers.providers.Web3Provider(window.ethereum);
      const accounts: string[] = await provider.send('eth_requestAccounts', []);
      const network = await provider.getNetwork();

      if (accounts.length > 0) {
        const currentAddr = ethers.utils.getAddress(accounts[0]);
        setAccount(currentAddr);
        setChainId(network.chainId);
        setNetworkName(networkLabel(network.chainId, network.name));
        await fetchPaymentsFromChain(currentAddr);
      }
    } catch (err: any) {
      setError(describeTxError(err, 'Error al conectar con MetaMask.'));
    }
  }, [fetchPaymentsFromChain]);

  useEffect(() => {
    if (!window.ethereum) return;
    const provider = new ethers.providers.Web3Provider(window.ethereum);
    provider
      .listAccounts()
      .then(async (accounts) => {
        if (accounts.length > 0) {
          const currentAddr = ethers.utils.getAddress(accounts[0]);
          const net = await provider.getNetwork();
          setAccount(currentAddr);
          setChainId(net.chainId);
          setNetworkName(networkLabel(net.chainId, net.name));
          await fetchPaymentsFromChain(currentAddr);
        }
      })
      .catch(() => undefined);

    const handleAccountsChanged = (accs: string[]) => {
      if (accs.length > 0) {
        const checksummed = ethers.utils.getAddress(accs[0]);
        setAccount(checksummed);
        fetchPaymentsFromChain(checksummed);
      } else {
        setAccount('');
      }
    };

    const handleChainChanged = () => {
      window.location.reload();
    };

    window.ethereum.on('accountsChanged', handleAccountsChanged);
    window.ethereum.on('chainChanged', handleChainChanged);

    return () => {
      window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
      window.ethereum.removeListener('chainChanged', handleChainChanged);
    };
  }, [fetchPaymentsFromChain]);

  // Elegir automáticamente la vista según el papel predominante de la cuenta
  useEffect(() => {
    if (!account || payments.length === 0) return;
    const lower = account.toLowerCase();
    const counts: Record<UserRole, number> = {
      client: payments.filter((p) => p.debtor.toLowerCase() === lower).length,
      provider: payments.filter((p) => p.beneficiary.toLowerCase() === lower).length,
      guarantor: payments.filter((p) => p.guarantor.toLowerCase() === lower).length,
    };
    const best = (Object.keys(counts) as UserRole[]).reduce((a, b) =>
      counts[b] > counts[a] ? b : a
    );
    if (counts[best] > 0) setRole(best);
    // Solo al cambiar de cuenta, para no pisar la elección manual del usuario
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  /**
   * Ejecuta una transacción contra el contrato: firma con MetaMask, espera confirmación,
   * resincroniza el estado y registra el evento en el log de actividad IPFS.
   */
  const runTx = async (
    pendingLabel: string,
    send: (contract: ethers.Contract) => Promise<ethers.ContractTransaction>,
    log?: TxLog
  ): Promise<ethers.ContractReceipt> => {
    setError(null);
    if (!window.ethereum) {
      const msg = 'MetaMask no detectado.';
      setError(msg);
      throw new Error(msg);
    }
    if (!isContractDeployed) {
      const msg = 'No hay un contrato DelayPayment desplegado en esta dirección y red.';
      setError(msg);
      throw new Error(msg);
    }

    setTxPending(pendingLabel);
    try {
      const provider = new ethers.providers.Web3Provider(window.ethereum);
      const contract = new ethers.Contract(contractAddress, DELAYED_PAYMENT_ABI, provider.getSigner());
      const tx = await send(contract);
      setLastTxHash(tx.hash);
      const receipt = await tx.wait();
      await fetchPaymentsFromChain(account);

      if (log) {
        try {
          await ipfsLogService.addEvent({
            paymentId: typeof log.paymentId === 'function' ? log.paymentId(receipt) : log.paymentId,
            type: log.type,
            author: account,
            role: log.role,
            message: log.message,
            cidAttachment: log.cidAttachment,
            txHash: tx.hash,
          });
        } catch (logErr) {
          console.warn('No se pudo registrar el evento en el log IPFS:', logErr);
        }
      }
      return receipt;
    } catch (err: any) {
      const msg = describeTxError(err, 'La transacción falló.');
      setError(msg);
      throw err;
    } finally {
      setTxPending(null);
    }
  };

  const idFromEvent = (receipt: ethers.ContractReceipt, event: string, arg: string) =>
    receipt.events?.find((e) => e.event === event)?.args?.[arg]?.toString();

  // ---------------------------------------------------------------------------
  // Deudor (cliente)
  // ---------------------------------------------------------------------------

  /** createPayment(...) y, si se pide, pay(id) por el total. */
  const createPayment = async (params: {
    dueTime: number;
    amountEth: string;
    beneficiary: string;
    agreementCID: string;
    fundImmediately?: boolean;
    /** Opcional: garante elegido por el deudor (se registra en el log IPFS, no on-chain). */
    designatedGuarantor?: string;
  }) => {
    const beneficiary = ethers.utils.getAddress(params.beneficiary.trim());
    const amountWei = ethers.utils.parseEther(params.amountEth);
    const designated = params.designatedGuarantor?.trim()
      ? ethers.utils.getAddress(params.designatedGuarantor.trim())
      : '';
    if (designated && designated === beneficiary) {
      const msg = 'El beneficiario no puede ser el garante del pago.';
      setError(msg);
      throw new Error(msg);
    }

    const receipt = await runTx(
      'Creando el pago (createPayment)...',
      (c) => c.createPayment(params.dueTime, amountWei, beneficiary, params.agreementCID),
      {
        paymentId: (r) => idFromEvent(r, 'NewPayment', '_id') || '0',
        type: 'MILESTONE_STARTED',
        role: 'client',
        message: `Pago creado por ${params.amountEth} ETH con el acuerdo en IPFS.`,
        cidAttachment: params.agreementCID,
      }
    );

    const newId = idFromEvent(receipt, 'NewPayment', '_id');
    if (designated && newId) {
      try {
        await ipfsLogService.addEvent({
          paymentId: newId,
          type: 'GUARANTOR_DESIGNATED',
          author: account,
          role: 'client',
          message: `El deudor designa a ${designated} como garante. Debe depositar la garantía con addGuarantor antes del vencimiento.`,
          designatedGuarantor: designated,
          txHash: receipt.transactionHash,
        });
      } catch (logErr) {
        console.warn('No se pudo registrar el garante designado en el log IPFS:', logErr);
        setError('El pago se creó, pero no se pudo registrar el garante designado en el log IPFS.');
      }
    }
    if (params.fundImmediately && newId) {
      await fundPayment(newId, params.amountEth);
    }
  };

  /** pay(id) con msg.value. */
  const fundPayment = (paymentId: string, amountEth: string) =>
    runTx(
      `Depositando ${amountEth} ETH en el pago ${formatShortId(paymentId)} (pay)...`,
      (c) => c.pay(paymentId, { value: ethers.utils.parseEther(amountEth) }),
      {
        paymentId,
        type: 'PROGRESS_UPDATE',
        role: 'client',
        message: `Depósito de ${amountEth} ETH en el escrow (pay).`,
      }
    );

  /** approvePayment(id): aprueba el entregable sin dividir. */
  const approvePayment = (paymentId: string) =>
    runTx(
      `Aprobando el entregable del pago ${formatShortId(paymentId)} (approvePayment)...`,
      (c) => c.approvePayment(paymentId),
      {
        paymentId,
        type: 'PROGRESS_UPDATE',
        role: 'client',
        message: 'Entregable aprobado por el cliente: el proveedor ya puede cobrar (approvePayment).',
      }
    );

  /**
   * splitAndApproveMilestone(id, amount): aprueba `amount` del pago. Usa primero lo ya
   * depositado y solo envía como msg.value lo que falte.
   */
  const splitAndApproveMilestone = async (paymentId: string, amountEth: string) => {
    const target = payments.find((p) => p.id === paymentId);
    if (!target) throw new Error('Pago no encontrado');
    const amountWei = ethers.utils.parseEther(amountEth);
    const value = splitValueNeeded(target, amountWei);

    await runTx(
      `Aprobando ${amountEth} ETH del pago ${formatShortId(paymentId)} (splitAndApproveMilestone)...`,
      (c) => c.splitAndApproveMilestone(paymentId, amountWei, { value }),
      {
        paymentId,
        type: 'PROGRESS_UPDATE',
        role: 'client',
        message: `Hito aprobado por ${amountEth} ETH (splitAndApproveMilestone).`,
        cidAttachment: target.deliverableCID,
      }
    );
  };

  /** disputePayment(id): exige fondeo completo; envía lo que falte como msg.value. */
  const disputePayment = (paymentId: string, valueWei: ethers.BigNumber, reason: string) =>
    runTx(
      `Abriendo disputa sobre el pago ${formatShortId(paymentId)} (disputePayment)...`,
      (c) => c.disputePayment(paymentId, { value: valueWei }),
      {
        paymentId,
        type: 'DISPUTE_NOTE',
        role: 'client',
        message: reason ? `Disputa abierta: ${reason}` : 'Disputa abierta por el cliente.',
      }
    );

  /** undisputePayment(id). */
  const undisputePayment = (paymentId: string) =>
    runTx(
      `Retirando la disputa del pago ${formatShortId(paymentId)} (undisputePayment)...`,
      (c) => c.undisputePayment(paymentId),
      {
        paymentId,
        type: 'DISPUTE_NOTE',
        role: 'client',
        message: 'Disputa retirada por el cliente.',
      }
    );

  /** payWithPayment(withId, debtId): salda una deuda con un cobro propio. */
  const payWithPayment = (receivableId: string, debtId: string) =>
    runTx(
      `Saldando la deuda ${formatShortId(debtId)} con el cobro ${formatShortId(receivableId)} (payWithPayment)...`,
      (c) => c.payWithPayment(receivableId, debtId),
      {
        paymentId: debtId,
        type: 'PROGRESS_UPDATE',
        role: 'client',
        message: `Deuda cubierta con el cobro ${formatShortId(receivableId)} (payWithPayment).`,
      }
    );

  // ---------------------------------------------------------------------------
  // Beneficiario (proveedor)
  // ---------------------------------------------------------------------------

  /** submitDeliverable(id, cid). */
  const submitDeliverable = (paymentId: string, deliverableCID: string) =>
    runTx(
      `Registrando el entregable del pago ${formatShortId(paymentId)} (submitDeliverable)...`,
      (c) => c.submitDeliverable(paymentId, deliverableCID),
      {
        paymentId,
        type: 'DELIVERABLE_SUBMITTED',
        role: 'provider',
        message: 'Entregable subido a IPFS y registrado en el contrato.',
        cidAttachment: deliverableCID,
      }
    );

  /** claim(id). */
  const claimPayment = (paymentId: string) =>
    runTx(
      `Cobrando el pago ${formatShortId(paymentId)} (claim)...`,
      (c) => c.claim(paymentId),
      {
        paymentId,
        type: 'PROGRESS_UPDATE',
        role: 'provider',
        message: 'Fondos cobrados por el proveedor (claim).',
      }
    );

  /** slashPayer(id): penaliza al deudor y, si hay garantía, la transfiere al que llama. */
  const slashPayer = (paymentId: string) =>
    runTx(
      `Penalizando al deudor del pago ${formatShortId(paymentId)} (slashPayer)...`,
      (c) => c.slashPayer(paymentId),
      {
        paymentId,
        type: 'DISPUTE_NOTE',
        role: 'provider',
        message: 'Deudor penalizado por vencimiento impago (slashPayer).',
      }
    );

  /** executeGuarantee(id): cobra la garantía de un pago vencido e impago. */
  const executeGuarantee = (paymentId: string) =>
    runTx(
      `Ejecutando la garantía del pago ${formatShortId(paymentId)} (executeGuarantee)...`,
      (c) => c.executeGuarantee(paymentId),
      {
        paymentId,
        type: 'DISPUTE_NOTE',
        role: 'provider',
        message: 'Garantía ejecutada por impago (executeGuarantee).',
      }
    );

  // ---------------------------------------------------------------------------
  // Garante
  // ---------------------------------------------------------------------------

  /** addGuarantor(id) con el depósito como msg.value. */
  const addGuarantor = (paymentId: string, amountEth: string) =>
    runTx(
      `Depositando ${amountEth} ETH como garantía del pago ${formatShortId(paymentId)} (addGuarantor)...`,
      (c) => c.addGuarantor(paymentId, { value: ethers.utils.parseEther(amountEth) }),
      {
        paymentId,
        type: 'PROGRESS_UPDATE',
        role: 'guarantor',
        message: `Garante asignado con un depósito de ${amountEth} ETH (addGuarantor).`,
      }
    );

  /** withdrawGuarantee(id). */
  const withdrawGuarantee = (paymentId: string) =>
    runTx(
      `Retirando la garantía del pago ${formatShortId(paymentId)} (withdrawGuarantee)...`,
      (c) => c.withdrawGuarantee(paymentId),
      {
        paymentId,
        type: 'PROGRESS_UPDATE',
        role: 'guarantor',
        message: 'Garantía devuelta al garante (withdrawGuarantee).',
      }
    );

  return {
    account,
    chainId,
    networkName,
    role,
    setRole,
    contractAddress,
    setContractAddress,
    startBlock,
    setStartBlock,
    isContractDeployed,
    payments,
    wrongNetwork,
    expectedNetwork: addresses.chainName,
    switchToExpectedNetwork,
    slashedCount,
    loading,
    txPending,
    error,
    setError,
    lastTxHash,
    connectWallet,
    refreshPayments: () => fetchPaymentsFromChain(account),
    // deudor
    createPayment,
    fundPayment,
    approvePayment,
    splitAndApproveMilestone,
    disputePayment,
    undisputePayment,
    payWithPayment,
    // beneficiario
    submitDeliverable,
    claimPayment,
    slashPayer,
    executeGuarantee,
    // garante
    addGuarantor,
    withdrawGuarantee,
  };
}

export type DelayedPaymentApi = ReturnType<typeof useDelayedPayment>;
