import React, { useEffect, useState } from 'react';
import {
  HardDrive,
  MessageSquarePlus,
  ExternalLink,
  Flag,
  Activity,
  AlertTriangle,
  Database,
  FileCheck2,
  Download,
  Link2,
  ShieldCheck,
} from 'lucide-react';
import { ActivityEventType, IpfsLogEntry, PaymentRecord, UserRole } from '../types/payment';
import { ipfsLogService } from '../services/ipfsLogService';
import { getIpfsGatewayUrl } from '../services/ipfsService';

interface IpfsActivityTimelineProps {
  account: string;
  role: UserRole;
  payments: PaymentRecord[];
  selectedPaymentId: string;
  onSelectPaymentId: (id: string) => void;
}

export const IpfsActivityTimeline: React.FC<IpfsActivityTimelineProps> = ({
  account,
  role,
  payments,
  selectedPaymentId,
  onSelectPaymentId,
}) => {
  const [entries, setEntries] = useState<IpfsLogEntry[]>([]);
  const [mfsPath, setMfsPath] = useState<string>(ipfsLogService.getMfsPath());
  const [indexCid, setIndexCid] = useState<string>(ipfsLogService.getIndexCid());
  const [kuboConnected, setKuboConnected] = useState<boolean>(ipfsLogService.isKuboConnected());
  const [eventType, setEventType] = useState<ActivityEventType>('PROGRESS_UPDATE');
  const [paymentIdInput, setPaymentIdInput] = useState<string>(
    selectedPaymentId !== 'ALL' ? selectedPaymentId : payments[0]?.id || '1001'
  );
  const [message, setMessage] = useState<string>('');
  const [cidAttachment, setCidAttachment] = useState<string>('');
  const [publishing, setPublishing] = useState<boolean>(false);

  const [importCidInput, setImportCidInput] = useState<string>('');
  const [importing, setImporting] = useState<boolean>(false);
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    ipfsLogService.init().then((info) => {
      setMfsPath(info.mfsPath);
      setIndexCid(info.indexCid);
      setKuboConnected(info.kuboConnected);
    });
    const unsubscribe = ipfsLogService.subscribe((allEntries) => {
      setEntries(allEntries);
      setIndexCid(ipfsLogService.getIndexCid());
      setKuboConnected(ipfsLogService.isKuboConnected());
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (selectedPaymentId !== 'ALL') {
      setPaymentIdInput(selectedPaymentId);
    }
  }, [selectedPaymentId]);

  const filteredEntries =
    selectedPaymentId === 'ALL'
      ? entries
      : entries.filter((e) => e.paymentId === selectedPaymentId);

  const headCid = ipfsLogService.getHeadCid();
  const shareableCid = indexCid || headCid;

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;

    setPublishing(true);
    try {
      await ipfsLogService.addEvent({
        paymentId: paymentIdInput || '1001',
        type: eventType,
        author: account || '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
        role,
        message: message.trim(),
        cidAttachment: cidAttachment.trim() || undefined,
      });
      setMessage('');
      setCidAttachment('');
      setIndexCid(ipfsLogService.getIndexCid());
      setKuboConnected(ipfsLogService.isKuboConnected());
    } finally {
      setPublishing(false);
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importCidInput.trim()) return;

    setImporting(true);
    setImportFeedback(null);
    try {
      const result = await ipfsLogService.importByCid(importCidInput);
      setImportFeedback({
        kind: 'success',
        text:
          result.importedCount > 0
            ? `Importadas ${result.importedCount} entrada(s) desde IPFS.`
            : 'CID resuelto; todas las entradas ya estaban presentes.',
      });
      setImportCidInput('');
      setIndexCid(ipfsLogService.getIndexCid());
      setKuboConnected(ipfsLogService.isKuboConnected());
    } catch (err: any) {
      setImportFeedback({
        kind: 'error',
        text: err?.message || 'No se pudo importar el CID especificado.',
      });
    } finally {
      setImporting(false);
    }
  };

  const getBadgeConfig = (type: ActivityEventType) => {
    switch (type) {
      case 'MILESTONE_STARTED':
        return {
          label: 'MILESTONE_STARTED',
          classes: 'border-sky-500/30 bg-sky-500/15 text-sky-700',
          icon: <Flag className="h-3 w-3" />,
        };
      case 'PROGRESS_UPDATE':
        return {
          label: 'PROGRESS_UPDATE',
          classes: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700',
          icon: <Activity className="h-3 w-3" />,
        };
      case 'DELIVERABLE_SUBMITTED':
        return {
          label: 'DELIVERABLE_SUBMITTED',
          classes: 'border-indigo-500/30 bg-indigo-500/15 text-indigo-700',
          icon: <FileCheck2 className="h-3 w-3" />,
        };
      case 'GUARANTOR_DESIGNATED':
        return {
          label: 'GUARANTOR_DESIGNATED',
          classes: 'border-amber-500/30 bg-amber-500/15 text-amber-800',
          icon: <ShieldCheck className="h-3 w-3" />,
        };
      case 'DISPUTE_NOTE':
        return {
          label: 'DISPUTE_NOTE',
          classes: 'border-rose-500/30 bg-rose-500/15 text-rose-700',
          icon: <AlertTriangle className="h-3 w-3" />,
        };
    }
  };

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span
                className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  kuboConnected ? 'animate-ping bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <span
                className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                  kuboConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </span>
            <h3 className="text-sm font-bold text-slate-900">IPFS Activity Log</h3>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700">
            <HardDrive className={`h-3 w-3 ${kuboConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
            {kuboConnected ? 'Kubo MFS' : 'Local Cache'}
          </span>
        </div>

        <div
          className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10px] text-slate-500"
          title={mfsPath}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <Database className="h-3 w-3 shrink-0 text-emerald-600" />
            <span className="truncate">{mfsPath}</span>
          </div>
          {shareableCid && (
            <a
              href={getIpfsGatewayUrl(shareableCid)}
              target="_blank"
              rel="noopener noreferrer"
              title={`Abrir ${indexCid ? 'Index' : 'Head'} CID en Gateway IPFS: ${shareableCid}`}
              className="inline-flex shrink-0 items-center gap-1 text-emerald-600 hover:underline"
            >
              <span>{indexCid ? 'Index' : 'Head'}</span>
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </div>

        {shareableCid && (
          <div
            className="mt-1.5 flex items-center gap-1.5 truncate px-1 font-mono text-[9px] text-slate-500"
            title={shareableCid}
          >
            <Link2 className="h-2.5 w-2.5 shrink-0 text-slate-500" />
            <span className="truncate">
              {indexCid ? 'Index CID:' : 'Head CID:'} {shareableCid}
            </span>
          </div>
        )}

        <form onSubmit={handleImport} className="mt-2.5 flex items-center gap-1.5">
          <input
            type="text"
            value={importCidInput}
            onChange={(e) => setImportCidInput(e.target.value)}
            placeholder="Importar CID (index.json o entrada)..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={importing || !importCidInput.trim()}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition hover:bg-slate-200 disabled:opacity-50"
          >
            <Download className="h-3 w-3 text-emerald-600" />
            <span>{importing ? '...' : 'Importar'}</span>
          </button>
        </form>

        {importFeedback && (
          <p
            className={`mt-1.5 text-[10px] ${
              importFeedback.kind === 'success' ? 'text-emerald-600' : 'text-rose-600'
            }`}
          >
            {importFeedback.text}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500">Filtrar por Token ID:</span>
          <select
            value={selectedPaymentId}
            onChange={(e) => onSelectPaymentId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">Todos los Pagos ({entries.length})</option>
            {payments.map((p) => (
              <option key={p.id} value={p.id}>
                Pago {p.shortId} ({p.amountEth} ETH)
              </option>
            ))}
          </select>
        </div>
      </div>

      <form onSubmit={handlePublish} className="space-y-2.5 border-b border-slate-200 bg-slate-50 p-4">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-500">
              Tipo de Evento
            </label>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value as ActivityEventType)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="MILESTONE_STARTED">MILESTONE_STARTED</option>
              <option value="PROGRESS_UPDATE">PROGRESS_UPDATE</option>
              <option value="DELIVERABLE_SUBMITTED">DELIVERABLE_SUBMITTED</option>
              <option value="DISPUTE_NOTE">DISPUTE_NOTE</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-500">
              Pago Asociado
            </label>
            <select
              value={paymentIdInput}
              onChange={(e) => setPaymentIdInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              {payments.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortId} ({p.amountEth} ETH)
                </option>
              ))}
            </select>
          </div>
        </div>

        <textarea
          rows={2}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Añadir nota de progreso, entregable o disputa al log en IPFS..."
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
        />

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={cidAttachment}
            onChange={(e) => setCidAttachment(e.target.value)}
            placeholder="CID de evidencia opcional (Qm...)"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={publishing || !message.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>Publicar</span>
          </button>
        </div>
      </form>

      <div className="max-h-[540px] flex-1 space-y-3 overflow-y-auto p-4">
        {filteredEntries.map((entry) => {
          const badge = getBadgeConfig(entry.type);
          return (
            <div
              key={entry.cid}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs transition hover:border-slate-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badge.classes}`}
                  >
                    {badge.icon}
                    {badge.label}
                  </span>
                  {entry.persistedOnIpfs === false && (
                    <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] text-amber-700">
                      Local
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-slate-500">
                  Pago #{entry.paymentId}
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-800">{entry.message}</p>

              {entry.cidAttachment && (
                <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1">
                  <span className="truncate font-mono text-[10px] text-emerald-600">
                    ipfs://{entry.cidAttachment}
                  </span>
                  <a
                    href={getIpfsGatewayUrl(entry.cidAttachment)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-2 inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-slate-700 hover:text-slate-900"
                  >
                    <span>Gateway</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
              )}

              {entry.txHash && (
                <div className="mt-1.5 truncate font-mono text-[10px] text-sky-600" title={entry.txHash}>
                  Tx: {entry.txHash.slice(0, 10)}…{entry.txHash.slice(-8)}
                </div>
              )}

              <div className="mt-2.5 flex items-center justify-between border-t border-slate-200 pt-2 text-[10px] text-slate-500">
                <span className="font-mono">
                  {entry.role === 'client' ? 'Deudor' : entry.role === 'guarantor' ? 'Garante' : 'Beneficiario'}:{' '}
                  {entry.author.slice(0, 6)}…{entry.author.slice(-4)}
                </span>
                <span>{new Date(entry.timestamp).toLocaleTimeString('es-ES')}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[9px] text-slate-500">
                <span className="truncate" title={entry.cid}>
                  CID: {entry.cid}
                </span>
                <a
                  href={getIpfsGatewayUrl(entry.cid)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-0.5 text-emerald-600 hover:text-emerald-700 hover:underline"
                >
                  <span>JSON</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
