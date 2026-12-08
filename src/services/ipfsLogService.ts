import { ActivityEventType, IpfsLogEntry, UserRole } from '../types/payment';
import { getIpfsGatewayUrl, getKuboClient } from './ipfsService';

const STORAGE_KEY = 'delayed_payment_ipfs_logs_v1';
const CHANNEL_NAME = 'ipfs_activity_log_delayed_payment';
const MFS_LOG_PATH = '/delayed-payment-logs/index.json';
const MAX_CHAIN_IMPORT_HOPS = 50;

type ActivityListener = (entries: IpfsLogEntry[]) => void;

interface IpfsLogIndexDocument {
  version: number;
  updatedAt: number;
  headCid?: string;
  entries: IpfsLogEntry[];
}

interface RawIpfsLogPayload {
  paymentId: string;
  type: ActivityEventType;
  author: string;
  role: UserRole;
  message: string;
  cidAttachment?: string;
  txHash?: string;
  designatedGuarantor?: string;
  prevCid?: string;
  timestamp: number;
}

async function readAsyncIterableToString(iterable: AsyncIterable<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  for await (const chunk of iterable) {
    chunks.push(chunk);
    totalLength += chunk.length;
  }

  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  return new TextDecoder().decode(merged);
}

async function computeFallbackCid(payloadJson: string): Promise<string> {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(payloadJson));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `Qm${hex.slice(0, 44)}`;
}

function isValidEntry(candidate: any): candidate is IpfsLogEntry {
  return (
    Boolean(candidate) &&
    typeof candidate.cid === 'string' &&
    typeof candidate.paymentId === 'string' &&
    typeof candidate.type === 'string' &&
    typeof candidate.author === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.timestamp === 'number'
  );
}

/**
 * Servicio de registro de actividad sobre IPFS puro (Kubo RPC + MFS + entradas JSON enlazadas por CID).
 *
 * - Cada entrada se serializa en JSON y se ancla en IPFS (`client.add(..., { pin: true })`),
 *   enlazando `prevCid` para formar una cadena verificable.
 * - El índice consolidado se mantiene en Kubo MFS (`/delayed-payment-logs/index.json`)
 *   para persistencia entre recargas e inspección directa en Kubo WebUI.
 * - Mantiene caché local (`localStorage`) y sincronización instantánea entre pestañas (`BroadcastChannel`).
 */
class IpfsActivityLogService {
  private entries: IpfsLogEntry[] = [];
  private listeners: Set<ActivityListener> = new Set();
  private channel: BroadcastChannel | null = null;
  private isInitialized = false;
  private kuboConnected = false;
  private indexCid = '';
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor() {
    this.loadLocalCache();
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event) => {
        if (event.data?.type === 'NEW_ENTRY' && isValidEntry(event.data.payload)) {
          this.mergeEntries([event.data.payload], true);
          if (typeof event.data.indexCid === 'string' && event.data.indexCid) {
            this.indexCid = event.data.indexCid;
          }
        }
      };
    }
  }

  public getMfsPath(): string {
    return MFS_LOG_PATH;
  }

  public getIndexCid(): string {
    return this.indexCid;
  }

  public getHeadCid(): string | undefined {
    const sorted = this.getEvents();
    const persisted = sorted.find((entry) => entry.persistedOnIpfs !== false);
    return persisted?.cid ?? sorted[0]?.cid;
  }

  public isKuboConnected(): boolean {
    return this.kuboConnected;
  }

  /**
   * Inicializa el log leyendo `/delayed-payment-logs/index.json` desde Kubo MFS
   * y fusionando con la caché local.
   */
  public async init(): Promise<{ mfsPath: string; indexCid: string; kuboConnected: boolean }> {
    if (this.isInitialized) {
      return {
        mfsPath: MFS_LOG_PATH,
        indexCid: this.indexCid,
        kuboConnected: this.kuboConnected,
      };
    }

    try {
      const client = getKuboClient();
      await client.id();
      this.kuboConnected = true;

      try {
        const rawIndex = await readAsyncIterableToString(client.files.read(MFS_LOG_PATH));
        const parsed = JSON.parse(rawIndex) as Partial<IpfsLogIndexDocument>;
        if (Array.isArray(parsed.entries)) {
          const valid = parsed.entries.filter(isValidEntry);
          if (valid.length > 0) {
            this.mergeEntries(valid, true);
          }
        }
        const stat = await client.files.stat(MFS_LOG_PATH);
        if (stat?.cid) {
          this.indexCid = stat.cid.toString();
        }
      } catch {
        // El archivo MFS aún no existe en este nodo; se creará en la primera escritura
      }
    } catch {
      this.kuboConnected = false;
    }

    if (this.entries.length === 0) {
      this.entries = this.getSeedEntries();
      this.persistLocal();
      this.notifyListeners();
    }

    this.isInitialized = true;
    return {
      mfsPath: MFS_LOG_PATH,
      indexCid: this.indexCid,
      kuboConnected: this.kuboConnected,
    };
  }

  private loadLocalCache(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.entries = parsed.filter(isValidEntry);
        }
      }
    } catch {
      this.entries = [];
    }
  }

  private getSeedEntries(): IpfsLogEntry[] {
    const now = Date.now();
    return [
      {
        cid: 'QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
        paymentId: '1001',
        type: 'MILESTONE_STARTED',
        author: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        role: 'provider',
        message: 'Hito #1 iniciado: Auditoría de seguridad y arquitectura del protocolo de pagos diferidos.',
        cidAttachment: 'QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
        timestamp: now - 3600 * 1000 * 5,
        persistedOnIpfs: false,
      },
      {
        cid: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
        prevCid: 'QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
        paymentId: '1001',
        type: 'PROGRESS_UPDATE',
        author: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        role: 'provider',
        message: 'Entregable intermedio anclado en IPFS Kubo. Pruebas unitarias de splitAndApproveMilestone al 100%.',
        cidAttachment: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
        timestamp: now - 3600 * 1000 * 2,
        persistedOnIpfs: false,
      },
    ];
  }

  private persistLocal(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch (e) {
      console.error('Error persistiendo caché local de IPFS Activity Log:', e);
    }
  }

  private async syncIndexToMfs(): Promise<string> {
    const client = getKuboClient();
    const doc: IpfsLogIndexDocument = {
      version: 1,
      updatedAt: Date.now(),
      headCid: this.getHeadCid(),
      entries: this.getEvents(),
    };

    const bytes = new TextEncoder().encode(JSON.stringify(doc, null, 2));
    await client.files.write(MFS_LOG_PATH, bytes, {
      create: true,
      parents: true,
      truncate: true,
    });

    const stat = await client.files.stat(MFS_LOG_PATH);
    if (stat?.cid) {
      this.indexCid = stat.cid.toString();
    }
    this.kuboConnected = true;
    return this.indexCid;
  }

  private mergeEntries(incoming: IpfsLogEntry[], notify = true): number {
    const byCid = new Map<string, IpfsLogEntry>();
    for (const entry of this.entries) {
      byCid.set(entry.cid, entry);
    }

    let addedCount = 0;
    for (const entry of incoming) {
      if (!byCid.has(entry.cid)) {
        byCid.set(entry.cid, entry);
        addedCount += 1;
      }
    }

    if (addedCount > 0) {
      this.entries = Array.from(byCid.values()).sort((a, b) => b.timestamp - a.timestamp);
      this.persistLocal();
      if (notify) this.notifyListeners();
    }

    return addedCount;
  }

  /**
   * Añade una nueva entrada inmutable en JSON a IPFS (pin + MFS index).
   * Las escrituras se serializan mediante cola para evitar colisiones en MFS.
   */
  public async addEvent(params: {
    paymentId: string;
    type: ActivityEventType;
    author: string;
    role: UserRole;
    message: string;
    cidAttachment?: string;
    txHash?: string;
    designatedGuarantor?: string;
  }): Promise<IpfsLogEntry> {
    const run = async (): Promise<IpfsLogEntry> => {
      const timestamp = Date.now();
      const prevCid = this.getHeadCid();
      const payload: RawIpfsLogPayload = {
        paymentId: params.paymentId,
        type: params.type,
        author: params.author,
        role: params.role,
        message: params.message,
        cidAttachment: params.cidAttachment?.trim() || undefined,
        txHash: params.txHash?.trim() || undefined,
        designatedGuarantor: params.designatedGuarantor?.trim() || undefined,
        prevCid,
        timestamp,
      };

      const serialized = JSON.stringify(payload, null, 2);
      let cid: string;
      let persistedOnIpfs = false;

      try {
        const client = getKuboClient();
        const added = await client.add(serialized, { pin: true });
        cid = added.cid.toString();
        persistedOnIpfs = true;
        this.kuboConnected = true;
      } catch (rpcError) {
        console.warn(
          'Kubo RPC no disponible al registrar entrada de actividad; usando CID determinista local:',
          rpcError
        );
        cid = await computeFallbackCid(serialized);
        this.kuboConnected = false;
      }

      const newEntry: IpfsLogEntry = {
        cid,
        prevCid,
        paymentId: payload.paymentId,
        type: payload.type,
        author: payload.author,
        role: payload.role,
        message: payload.message,
        cidAttachment: payload.cidAttachment,
        txHash: payload.txHash,
        designatedGuarantor: payload.designatedGuarantor,
        timestamp,
        persistedOnIpfs,
      };

      this.entries = [newEntry, ...this.entries.filter((e) => e.cid !== newEntry.cid)].sort(
        (a, b) => b.timestamp - a.timestamp
      );
      this.persistLocal();

      if (persistedOnIpfs) {
        try {
          await this.syncIndexToMfs();
        } catch (mfsErr) {
          console.warn('Entrada anclada en IPFS, aviso actualizando índice MFS:', mfsErr);
        }
      }

      this.channel?.postMessage({
        type: 'NEW_ENTRY',
        payload: newEntry,
        indexCid: this.indexCid,
      });
      this.notifyListeners();

      return newEntry;
    };

    const queued = this.writeQueue.then(run, run);
    this.writeQueue = queued.catch(() => {});
    return queued;
  }

  private async fetchJsonByCid(cleanCid: string): Promise<any> {
    try {
      const client = getKuboClient();
      const raw = await readAsyncIterableToString(client.cat(cleanCid));
      this.kuboConnected = true;
      return JSON.parse(raw);
    } catch {
      const response = await fetch(getIpfsGatewayUrl(cleanCid));
      if (!response.ok) {
        throw new Error(`No se pudo resolver el CID ${cleanCid} en IPFS (${response.status})`);
      }
      return response.json();
    }
  }

  /**
   * Importa un índice completo (`index.json`) o una entrada individual (siguiendo su cadena `prevCid`)
   * desde Kubo RPC o desde el Gateway HTTP local (:8080).
   */
  public async importByCid(cidInput: string): Promise<{ importedCount: number; totalVisited: number }> {
    const cleanCid = cidInput.replace(/^ipfs:\/\//, '').trim();
    if (!cleanCid) {
      throw new Error('Introduce un CID válido de IPFS.');
    }

    const firstDoc = await this.fetchJsonByCid(cleanCid);
    const collected: IpfsLogEntry[] = [];
    let totalVisited = 1;

    if (Array.isArray(firstDoc?.entries)) {
      for (const item of firstDoc.entries) {
        if (isValidEntry(item)) {
          collected.push({ ...item, persistedOnIpfs: item.persistedOnIpfs ?? true });
        }
      }
    } else {
      const visited = new Set<string>();
      let currentCid: string | undefined = cleanCid;
      let currentDoc: any = firstDoc;

      while (currentCid && visited.size < MAX_CHAIN_IMPORT_HOPS) {
        if (visited.has(currentCid)) break;
        visited.add(currentCid);

        const candidate: IpfsLogEntry = {
          cid: currentCid,
          prevCid: typeof currentDoc?.prevCid === 'string' ? currentDoc.prevCid : undefined,
          paymentId: String(currentDoc?.paymentId ?? ''),
          type: currentDoc?.type,
          author: String(currentDoc?.author ?? ''),
          role:
            currentDoc?.role === 'client' || currentDoc?.role === 'guarantor'
              ? currentDoc.role
              : 'provider',
          message: String(currentDoc?.message ?? ''),
          cidAttachment:
            typeof currentDoc?.cidAttachment === 'string' ? currentDoc.cidAttachment : undefined,
          txHash: typeof currentDoc?.txHash === 'string' ? currentDoc.txHash : undefined,
          designatedGuarantor:
            typeof currentDoc?.designatedGuarantor === 'string' ? currentDoc.designatedGuarantor : undefined,
          timestamp: Number(currentDoc?.timestamp ?? Date.now()),
          persistedOnIpfs: true,
        };

        if (!isValidEntry(candidate)) {
          break;
        }
        collected.push(candidate);

        const nextCid = candidate.prevCid;
        if (!nextCid || visited.has(nextCid)) break;

        try {
          currentDoc = await this.fetchJsonByCid(nextCid);
          currentCid = nextCid;
          totalVisited += 1;
        } catch {
          break;
        }
      }
    }

    if (collected.length === 0) {
      throw new Error('El documento IPFS no contiene entradas de actividad válidas.');
    }

    const importedCount = this.mergeEntries(collected, true);

    if (importedCount > 0 && this.kuboConnected) {
      try {
        await this.syncIndexToMfs();
      } catch {
        // Mantener en caché local si MFS no está disponible
      }
    }

    return { importedCount, totalVisited };
  }

  public getEvents(paymentIdFilter?: string): IpfsLogEntry[] {
    if (!paymentIdFilter || paymentIdFilter === 'ALL') {
      return [...this.entries].sort((a, b) => b.timestamp - a.timestamp);
    }
    return this.entries
      .filter((e) => e.paymentId === paymentIdFilter)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  public subscribe(listener: ActivityListener): () => void {
    this.listeners.add(listener);
    listener(this.getEvents());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const snapshot = this.getEvents();
    this.listeners.forEach((cb) => cb(snapshot));
  }
}

export const ipfsLogService = new IpfsActivityLogService();
