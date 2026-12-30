import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Copy,
  Download,
  Gift,
  History,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import type {
  SiroClubActivation,
  SiroClubCode,
  SiroClubCodeStatus,
  SiroClubPrize,
  SiroClubPrizeType,
  SiroClubProbabilityVersion,
  SiroClubStats,
} from '../types';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';

type ClubTab = 'codigos' | 'premios' | 'probabilidades' | 'estadisticas';

const PRIZE_TYPE_LABELS: Record<SiroClubPrizeType, string> = {
  descuento_porcentaje: 'Descuento porcentual (%)',
  descuento_fijo: 'Descuento monto fijo',
  producto_gratis: 'Producto gratis',
  muestra_gratis: 'Muestra gratis',
  envio_gratis: 'Envío gratis',
  regalo_especial: 'Regalo especial',
  sin_premio: 'Sin premio (Sigue participando)',
  otro: 'Otro beneficio',
};

const STATUS_LABELS: Record<SiroClubCodeStatus, string> = {
  DISPONIBLE: 'Disponible',
  HABILITADO: 'Habilitado',
  RECLAMADO: 'Reclamado',
  UTILIZADO: 'Utilizado',
  VENCIDO: 'Vencido',
  DESACTIVADO: 'Desactivado',
};

const STATUS_TONE: Record<SiroClubCodeStatus, string> = {
  DISPONIBLE: 'text-emerald-700',
  HABILITADO: 'text-indigo-700',
  RECLAMADO: 'text-sky-700',
  UTILIZADO: 'text-slate-700',
  VENCIDO: 'text-amber-700',
  DESACTIVADO: 'text-rose-700',
};

export default function SiroClubView() {
  const { can } = useUserPermissions();
  const canManageCodes = can('siro_club.codigos') || can('siro_club.premios');
  const canManagePrizes = can('siro_club.premios');
  const canManageProbs = can('siro_club.probabilidades') || can('siro_club.premios');
  const canRedeem = can('siro_club.canjear') || can('ventas.crear');

  const [subTab, setSubTab] = useState<ClubTab>('codigos');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [codes, setCodes] = useState<SiroClubCode[]>([]);
  const [prizes, setPrizes] = useState<SiroClubPrize[]>([]);
  const [versions, setVersions] = useState<SiroClubProbabilityVersion[]>([]);
  const [stats, setStats] = useState<SiroClubStats | null>(null);
  const [activations, setActivations] = useState<SiroClubActivation[]>([]);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'TODOS' | SiroClubCodeStatus>('TODOS');
  const [searchQuery, setSearchQuery] = useState('');

  // Code generation form
  const [genQty, setGenQty] = useState<number>(10);
  const [genExpiresAt, setGenExpiresAt] = useState<string>('');
  const [genChannel, setGenChannel] = useState<string>('TIENDA_FISICA');
  const [genNotes, setGenNotes] = useState<string>('');
  const [generating, setGenerating] = useState(false);

  // History modal & Deactivate confirm
  const [historyCode, setHistoryCode] = useState<SiroClubCode | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<SiroClubCode | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');

  // Batch deletion modal
  const [deleteBatchTarget, setDeleteBatchTarget] = useState<{
    batchId: string;
    total: number;
    redeemed: number;
    available: number;
    channel: string;
    notes?: string;
    issuedAt?: string;
  } | null>(null);
  const [includeRedeemedInBatchDelete, setIncludeRedeemedInBatchDelete] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);

  // Prize modal & delete confirm
  const [prizeModalOpen, setPrizeModalOpen] = useState(false);
  const [editingPrize, setEditingPrize] = useState<SiroClubPrize | null>(null);
  const [prizeForm, setPrizeForm] = useState({
    name: '',
    description: '',
    prizeType: 'descuento_porcentaje' as SiroClubPrizeType,
    discountPercent: 10,
    imageOrIcon: 'gift',
    probability: 0,
    availableQty: 100,
    status: 'ACTIVO' as 'ACTIVO' | 'INACTIVO',
    startsAt: '',
    endsAt: '',
  });
  const [deletePrizeTarget, setDeletePrizeTarget] = useState<SiroClubPrize | null>(null);

  // Probability editor
  const [probDraft, setProbDraft] = useState<Record<string, number>>({});
  const [probLabel, setProbLabel] = useState('');
  const [probNotes, setProbNotes] = useState('');
  const [savingProbs, setSavingProbs] = useState(false);

  // Roulette tester & quick validate/redeem console
  const [terminalCode, setTerminalCode] = useState('');
  const [terminalSubtotal, setTerminalSubtotal] = useState<string>('100');
  const [terminalOrderRef, setTerminalOrderRef] = useState<string>('');
  const [terminalResult, setTerminalResult] = useState<any>(null);
  const [terminalBusy, setTerminalBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [codesRes, prizesRes, versRes, statsRes] = await Promise.all([
        siroApiFetch<{ codes: SiroClubCode[] }>('/api/siro/club/codes'),
        siroApiFetch<{ prizes: SiroClubPrize[] }>('/api/siro/club/prizes'),
        siroApiFetch<{ versions: SiroClubProbabilityVersion[] }>('/api/siro/club/probabilities/versions'),
        siroApiFetch<{ stats: SiroClubStats; recentActivations: SiroClubActivation[] }>('/api/siro/club/stats'),
      ]);
      const loadedCodes = Array.isArray(codesRes?.codes) ? codesRes.codes : [];
      const loadedPrizes = Array.isArray(prizesRes?.prizes) ? prizesRes.prizes : [];
      setCodes(loadedCodes);
      setPrizes(loadedPrizes);
      setVersions(Array.isArray(versRes?.versions) ? versRes.versions : []);
      setStats(statsRes?.stats || null);
      setActivations(Array.isArray(statsRes?.recentActivations) ? statsRes.recentActivations : []);

      const nextDraft: Record<string, number> = {};
      loadedPrizes.forEach((p) => {
        if (p.status === 'ACTIVO') {
          nextDraft[p.id] = Number(p.probability || 0);
        }
      });
      setProbDraft(nextDraft);
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error cargando SIRO CLUB.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const { status: wsStatus } = useSiroRealtime(['siro_club'], () => {
    void loadAll();
  });

  const filteredCodes = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return codes.filter((c) => {
      if (statusFilter !== 'TODOS' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.code.toUpperCase().includes(q) ||
        String(c.prizeName || '').toUpperCase().includes(q) ||
        String(c.batchId || '').toUpperCase().includes(q) ||
        String(c.orderRef || '').toUpperCase().includes(q)
      );
    });
  }, [codes, statusFilter, searchQuery]);

  const codeBatches = useMemo(() => {
    const map = new Map<
      string,
      {
        batchId: string;
        total: number;
        available: number;
        claimed: number;
        redeemed: number;
        channel: string;
        notes?: string;
        issuedAt?: string;
      }
    >();
    for (const c of codes) {
      const bid = String(c.batchId || '').trim();
      if (!bid) continue;
      let entry = map.get(bid);
      if (!entry) {
        entry = {
          batchId: bid,
          total: 0,
          available: 0,
          claimed: 0,
          redeemed: 0,
          channel: c.channel || 'TIENDA_FISICA',
          notes: c.notes,
          issuedAt: c.issuedAt,
        };
        map.set(bid, entry);
      }
      entry.total += 1;
      if (c.status === 'DISPONIBLE' || c.status === 'HABILITADO') entry.available += 1;
      else if (c.status === 'RECLAMADO') entry.claimed += 1;
      else if (c.status === 'UTILIZADO') entry.redeemed += 1;
      if (!entry.notes && c.notes) entry.notes = c.notes;
      if (c.issuedAt && (!entry.issuedAt || c.issuedAt > entry.issuedAt)) entry.issuedAt = c.issuedAt;
    }
    return Array.from(map.values()).sort(
      (a, b) => Date.parse(b.issuedAt || '') - Date.parse(a.issuedAt || '')
    );
  }, [codes]);

  const activePrizes = useMemo(() => prizes.filter((p) => p.status === 'ACTIVO'), [prizes]);

  const probTotal = useMemo(() => {
    return activePrizes.reduce((acc, p) => acc + Number(probDraft[p.id] ?? p.probability ?? 0), 0);
  }, [activePrizes, probDraft]);

  const probValid = activePrizes.length > 0 && Math.abs(probTotal - 100) <= 0.01;

  const handleGenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setGenerating(true);
    try {
      const res = await siroApiFetch<{ batchId: string; codes: SiroClubCode[] }>(
        '/api/siro/club/codes/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            quantity: genQty,
            expiresAt: genExpiresAt ? new Date(`${genExpiresAt}T23:59:59`).toISOString() : undefined,
            channel: genChannel,
            notes: genNotes || undefined,
          }),
        }
      );
      setBanner({
        type: 'ok',
        text: `Se generaron ${res.codes.length} códigos únicos SIRO CLUB (Lote ${res.batchId}).`,
      });
      setGenNotes('');
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error generando códigos.' });
    } finally {
      setGenerating(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/siro/club/codes/export.csv', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('No se pudo exportar CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `siro-club-codigos-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error exportando CSV.' });
    }
  };

  const handleCopyCode = async (codeStr: string) => {
    try {
      await navigator.clipboard.writeText(codeStr);
      setBanner({ type: 'ok', text: `Código ${codeStr} copiado al portapapeles.` });
    } catch {
      setBanner({ type: 'ok', text: `Código listo: ${codeStr}` });
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      await siroApiFetch(`/api/siro/club/codes/${deactivateTarget.id}/deactivate`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: deactivateReason || 'Desactivado por administrador' }),
      });
      setDeactivateTarget(null);
      setDeactivateReason('');
      setBanner({ type: 'ok', text: `Código ${deactivateTarget.code} desactivado.` });
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error desactivando código.' });
    }
  };

  const handleConfirmDeleteBatch = async () => {
    if (!deleteBatchTarget || deletingBatch) return;
    setDeletingBatch(true);
    setBanner(null);
    try {
      const qs = includeRedeemedInBatchDelete ? '?includeRedeemed=true' : '';
      const res = await siroApiFetch<{
        ok: boolean;
        batchId: string;
        deletedCount: number;
        skippedRedeemedCount: number;
      }>(`/api/siro/club/batches/${encodeURIComponent(deleteBatchTarget.batchId)}${qs}`, {
        method: 'DELETE',
        body: JSON.stringify({ includeRedeemed: includeRedeemedInBatchDelete }),
      });
      if (searchQuery.trim().toUpperCase() === deleteBatchTarget.batchId.toUpperCase()) {
        setSearchQuery('');
      }
      const extra =
        res.skippedRedeemedCount > 0
          ? ` (${res.skippedRedeemedCount} código(s) canjeado(s) se conservaron).`
          : '.';
      setBanner({
        type: 'ok',
        text: `Se eliminaron ${res.deletedCount} código(s) del lote ${res.batchId}${extra}`,
      });
      setDeleteBatchTarget(null);
      setIncludeRedeemedInBatchDelete(false);
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error eliminando lote de códigos.' });
    } finally {
      setDeletingBatch(false);
    }
  };

  const openNewPrizeModal = () => {
    setEditingPrize(null);
    setPrizeForm({
      name: '',
      description: '',
      prizeType: 'descuento_porcentaje',
      discountPercent: 10,
      imageOrIcon: 'gift',
      probability: activePrizes.length === 0 ? 100 : 0,
      availableQty: 100,
      status: 'ACTIVO',
      startsAt: '',
      endsAt: '',
    });
    setPrizeModalOpen(true);
  };

  const openEditPrizeModal = (prize: SiroClubPrize) => {
    setEditingPrize(prize);
    setPrizeForm({
      name: prize.name,
      description: prize.description || '',
      prizeType: prize.prizeType,
      discountPercent: Number(prize.discountPercent || 0),
      imageOrIcon: prize.imageOrIcon || 'gift',
      probability: Number(prize.probability || 0),
      availableQty: Number(prize.availableQty ?? 100),
      status: prize.status,
      startsAt: prize.startsAt ? prize.startsAt.slice(0, 10) : '',
      endsAt: prize.endsAt ? prize.endsAt.slice(0, 10) : '',
    });
    setPrizeModalOpen(true);
  };

  const handleSavePrize = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const payload = {
        ...prizeForm,
        startsAt: prizeForm.startsAt ? new Date(`${prizeForm.startsAt}T00:00:00`).toISOString() : undefined,
        endsAt: prizeForm.endsAt ? new Date(`${prizeForm.endsAt}T23:59:59`).toISOString() : undefined,
      };
      if (editingPrize) {
        await siroApiFetch(`/api/siro/club/prizes/${editingPrize.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Premio "${prizeForm.name}" actualizado.` });
      } else {
        await siroApiFetch('/api/siro/club/prizes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Premio "${prizeForm.name}" creado.` });
      }
      setPrizeModalOpen(false);
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error guardando premio.' });
    }
  };

  const handleTogglePrizeStatus = async (prize: SiroClubPrize) => {
    try {
      const nextStatus = prize.status === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO';
      await siroApiFetch(`/api/siro/club/prizes/${prize.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error cambiando estado del premio.' });
    }
  };

  const handleConfirmDeletePrize = async () => {
    if (!deletePrizeTarget) return;
    try {
      await siroApiFetch(`/api/siro/club/prizes/${deletePrizeTarget.id}`, { method: 'DELETE' });
      setDeletePrizeTarget(null);
      setBanner({ type: 'ok', text: `Premio eliminado.` });
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error eliminando premio.' });
    }
  };

  const handleEqualSplitProbabilities = () => {
    if (activePrizes.length === 0) return;
    const base = Math.floor((10000 / activePrizes.length)) / 100;
    const next: Record<string, number> = {};
    let acc = 0;
    activePrizes.forEach((p, idx) => {
      if (idx === activePrizes.length - 1) {
        next[p.id] = Number((100 - acc).toFixed(2));
      } else {
        next[p.id] = base;
        acc += base;
      }
    });
    setProbDraft(next);
  };

  const handleSaveProbabilities = async () => {
    if (!probValid) return;
    setSavingProbs(true);
    setBanner(null);
    try {
      const allocations = activePrizes.map((p) => ({
        prizeId: p.id,
        probability: Number(probDraft[p.id] ?? p.probability ?? 0),
      }));
      await siroApiFetch('/api/siro/club/probabilities/save', {
        method: 'POST',
        body: JSON.stringify({
          allocations,
          label: probLabel.trim() || undefined,
          notes: probNotes.trim() || undefined,
        }),
      });
      setProbLabel('');
      setProbNotes('');
      setBanner({ type: 'ok', text: 'Probabilidades guardadas y nueva versión registrada.' });
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error guardando probabilidades.' });
    } finally {
      setSavingProbs(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    setBanner(null);
    try {
      await siroApiFetch(`/api/siro/club/probabilities/restore/${versionId}`, { method: 'POST' });
      setBanner({ type: 'ok', text: 'Versión de probabilidades restaurada correctamente.' });
      await loadAll();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error restaurando versión.' });
    }
  };

  const handleTerminalValidate = async () => {
    if (!terminalCode.trim()) return;
    setTerminalBusy(true);
    try {
      const res = await siroApiFetch('/api/siro/club/validate', {
        method: 'POST',
        body: JSON.stringify({ code: terminalCode.trim() }),
      });
      setTerminalResult({ mode: 'validate', ...res });
    } catch (e: any) {
      setTerminalResult({ mode: 'error', message: e?.message });
    } finally {
      setTerminalBusy(false);
    }
  };

  const handleTerminalSpin = async () => {
    if (!terminalCode.trim()) return;
    setTerminalBusy(true);
    try {
      const res = await siroApiFetch('/api/siro/club/spin', {
        method: 'POST',
        body: JSON.stringify({ code: terminalCode.trim() }),
      });
      setTerminalResult({ mode: 'spin', ...res });
      await loadAll();
    } catch (e: any) {
      setTerminalResult({ mode: 'error', message: e?.message });
    } finally {
      setTerminalBusy(false);
    }
  };

  const handleTerminalRedeem = async () => {
    if (!terminalCode.trim()) return;
    setTerminalBusy(true);
    try {
      const res = await siroApiFetch('/api/siro/club/redeem', {
        method: 'POST',
        body: JSON.stringify({
          code: terminalCode.trim(),
          orderRef: terminalOrderRef.trim() || undefined,
          saleSubtotal: Number(terminalSubtotal || 0),
        }),
      });
      setTerminalResult({ mode: 'redeem', ...res });
      await loadAll();
    } catch (e: any) {
      setTerminalResult({ mode: 'error', message: e?.message });
    } finally {
      setTerminalBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>SIRO CLUB</span>
            <span aria-hidden="true">·</span>
            <span>Ruleta promocional</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {wsStatus === 'connected' ? 'Sincronización en vivo' : 'Modo consulta'}
            </span>
          </div>
          <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-1">
            Administrador SIRO CLUB
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Generación de códigos únicos, editor de premios de ruleta, control estricto de probabilidades y canjes atómicos.
          </p>
        </div>

        {/* Segmented Sub-tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
          {(
            [
              { id: 'codigos', label: 'Códigos', icon: Ticket },
              { id: 'premios', label: 'Premios', icon: Gift },
              { id: 'probabilidades', label: 'Probabilidades', icon: Percent },
              { id: 'estadisticas', label: 'Estadísticas y Canjes', icon: Award },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            banner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="Cerrar aviso"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: 'Generados', value: stats.totalGenerated },
            { label: 'Disponibles', value: stats.available },
            { label: 'Habilitados', value: stats.enabled ?? 0 },
            { label: 'Reclamados', value: stats.claimed },
            { label: 'Canjeados', value: stats.redeemed },
            { label: 'Vencidos / Inact.', value: stats.expired + stats.deactivated },
            { label: 'Tasa de Canje', value: `${stats.redemptionRate.toFixed(1)}%` },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-white border border-slate-200 rounded-xl px-4 py-3"
            >
              <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
              <div className="text-xl font-bold text-slate-950 font-mono tabular-nums mt-0.5">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: CÓDIGOS */}
      {subTab === 'codigos' && (
        <div className="space-y-4">
          {canManageCodes && (
            <form
              onSubmit={handleGenerateCodes}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-950">Generar Códigos SIRO CLUB</h2>
                  <p className="text-xs text-slate-500">
                    Generación criptográfica única formato SIRO-XXXX-XXXX sin datos personales del cliente.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download size={14} />
                  <span>Exportar CSV</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cantidad (1 - 500)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={genQty}
                    onChange={(e) => setGenQty(Math.max(1, Math.min(500, Number(e.target.value || 1))))}
                    className="w-full h-10 px-3 border border-slate-200 rounded-xl text-sm font-mono tabular-nums text-slate-950 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de expiración (opcional)
                  </label>
                  <input
                    type="date"
                    value={genExpiresAt}
                    onChange={(e) => setGenExpiresAt(e.target.value)}
                    className="w-full h-10 px-3 border border-slate-200 rounded-xl text-sm text-slate-950 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Canal</label>
                  <select
                    value={genChannel}
                    onChange={(e) => setGenChannel(e.target.value)}
                    className="w-full h-10 px-3 border border-slate-200 rounded-xl text-sm text-slate-950 bg-white focus:outline-none focus:border-slate-900"
                  >
                    <option value="TIENDA_FISICA">Tienda Física / Tarjeta</option>
                    <option value="CATALOGO_WEB">Catálogo Digital Web</option>
                    <option value="EVENTO">Evento / Lanzamiento</option>
                    <option value="VIP">Campaña VIP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nota de lote</label>
                  <input
                    type="text"
                    value={genNotes}
                    onChange={(e) => setGenNotes(e.target.value)}
                    placeholder="Ej. Lote Navidad"
                    className="w-full h-10 px-3 border border-slate-200 rounded-xl text-sm text-slate-950 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    disabled={generating}
                    className="w-full h-10 px-4 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={15} />
                    <span>{generating ? 'Generando...' : 'Generar Códigos'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Batches Panel */}
          {codeBatches.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-950">Lotes generados</h2>
                  <p className="text-xs text-slate-500">
                    Filtra o elimina un lote completo de códigos SIRO CLUB.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {codeBatches.length} {codeBatches.length === 1 ? 'lote' : 'lotes'}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {codeBatches.map((b) => (
                  <div
                    key={b.batchId}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-950">{b.batchId}</span>
                        {b.notes && (
                          <span className="text-slate-700 font-medium truncate">· {b.notes}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span>{b.channel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {b.issuedAt ? b.issuedAt.slice(0, 10) : '—'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {b.total} total
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-emerald-700">
                          {b.available} disp.
                        </span>
                        {b.claimed > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-sky-700">
                              {b.claimed} recl.
                            </span>
                          </>
                        )}
                        {b.redeemed > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-600">
                              {b.redeemed} canj.
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSearchQuery(b.batchId)}
                        className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                      >
                        Ver códigos
                      </button>
                      {canManageCodes && (
                        <button
                          type="button"
                          onClick={() => {
                            setIncludeRedeemedInBatchDelete(false);
                            setDeleteBatchTarget(b);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-rose-200 bg-rose-50 text-rose-700 rounded-lg hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 size={13} />
                          <span>Eliminar lote</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter & Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                {(
                  [
                    'TODOS',
                    'DISPONIBLE',
                    'HABILITADO',
                    'RECLAMADO',
                    'UTILIZADO',
                    'VENCIDO',
                    'DESACTIVADO',
                  ] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition cursor-pointer whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'TODOS' ? 'Todos' : STATUS_LABELS[st]}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar código, lote o premio..."
                    className="w-full h-9 pl-8 pr-3 border border-slate-200 rounded-xl text-xs text-slate-950 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="h-9 px-3 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                  <span>Actualizar</span>
                </button>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Cargando códigos SIRO CLUB...</div>
            ) : filteredCodes.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">Sin códigos en esta vista</p>
                <p className="text-xs text-slate-500">
                  Genera nuevos códigos SIRO-XXXX-XXXX para imprimir tarjetas o distribuir en compras.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Código</th>
                      <th className="py-2.5 px-3">Estado</th>
                      <th className="py-2.5 px-3">Premio Asignado</th>
                      <th className="py-2.5 px-3">Canal / Lote</th>
                      <th className="py-2.5 px-3">Emitido / Expira</th>
                      <th className="py-2.5 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredCodes.slice(0, 200).map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-950 whitespace-nowrap">
                          {c.code}
                        </td>
                        <td className={`py-2.5 px-3 font-semibold whitespace-nowrap ${STATUS_TONE[c.status]}`}>
                          {STATUS_LABELS[c.status]}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          {c.prizeName ? (
                            <span>
                              {c.prizeName}
                              {c.discountPercent ? ` (${c.discountPercent}%)` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">Pendiente de ruleta</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500">
                          <span>{c.channel || 'TIENDA'}</span>
                          {c.batchId && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono text-[11px]">{c.batchId}</span>
                            </>
                          )}
                          {c.orderRef && (
                            <div className="text-[11px] font-semibold text-indigo-700 font-mono tabular-nums">
                              Voucher: {c.orderRef} · No repetible
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          <span>{c.issuedAt ? c.issuedAt.slice(0, 10) : '—'}</span>
                          <span aria-hidden="true"> / </span>
                          <span>{c.expiresAt ? c.expiresAt.slice(0, 10) : 'Sin límite'}</span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(c.code)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                              title="Copiar código"
                            >
                              <Copy size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryCode(c)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                              title="Ver historial"
                            >
                              <History size={14} />
                            </button>
                            {canManageCodes && c.status !== 'UTILIZADO' && c.status !== 'DESACTIVADO' && (
                              <button
                                type="button"
                                onClick={() => setDeactivateTarget(c)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Desactivar código"
                              >
                                <ShieldAlert size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PREMIOS */}
      {subTab === 'premios' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-950">Premios de la Ruleta SIRO CLUB</h2>
              <p className="text-xs text-slate-500">
                Configura descuentos, muestras o regalos disponibles, su vigencia y stock promocional.
              </p>
            </div>
            {canManagePrizes && (
              <button
                type="button"
                onClick={openNewPrizeModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer whitespace-nowrap"
              >
                <Plus size={14} />
                <span>Nuevo Premio</span>
              </button>
            )}
          </div>

          {prizes.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">No hay premios registrados</p>
              <p className="text-xs text-slate-500">
                Crea al menos un premio activo y asigna el 100% de probabilidad antes de activar la ruleta.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Premio</th>
                    <th className="py-2.5 px-3">Tipo / Descuento</th>
                    <th className="py-2.5 px-3 text-right">Probabilidad</th>
                    <th className="py-2.5 px-3 text-right">Stock Disp. / Recl.</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {prizes.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-950">{p.name}</div>
                        {p.description && <div className="text-[11px] text-slate-500">{p.description}</div>}
                      </td>
                      <td className="py-3 px-3 text-slate-700">
                        <span>{PRIZE_TYPE_LABELS[p.prizeType] || p.prizeType}</span>
                        {p.discountPercent > 0 && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono font-semibold">{p.discountPercent}%</span>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-slate-950">
                        {Number(p.probability || 0).toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {p.availableQty} / {p.claimedQty}
                      </td>
                      <td className="py-3 px-3">
                        <span className={p.status === 'ACTIVO' ? 'text-emerald-700 font-semibold' : 'text-slate-400 font-medium'}>
                          {p.status === 'ACTIVO' ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManagePrizes && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleTogglePrizeStatus(p)}
                              className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              {p.status === 'ACTIVO' ? 'Desactivar' : 'Activar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditPrizeModal(p)}
                              className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletePrizeTarget(p)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Eliminar premio"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PROBABILIDADES Y VERSIONES */}
      {subTab === 'probabilidades' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-950">Distribución Exacta (100.00%)</h2>
                <p className="text-xs text-slate-500">
                  La suma de los premios activos debe ser exactamente 100.00%. El sorteo ocurre exclusivamente en el servidor.
                </p>
              </div>
              {canManageProbs && activePrizes.length > 0 && (
                <button
                  type="button"
                  onClick={handleEqualSplitProbabilities}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Distribuir equitativamente
                </button>
              )}
            </div>

            {/* Sum meter */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-slate-600">Suma actual de premios activos</div>
                <div className={`text-lg font-bold font-mono tabular-nums ${probValid ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {probTotal.toFixed(2)}%
                </div>
              </div>
              <div className="text-xs text-right">
                {probValid ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <CheckCircle2 size={15} /> Lista para guardar
                  </span>
                ) : (
                  <span className="font-semibold text-rose-700">
                    Diferencia: {(100 - probTotal).toFixed(2)}%
                  </span>
                )}
              </div>
            </div>

            {activePrizes.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No hay premios activos. Crea o activa premios en la pestaña "Premios".
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activePrizes.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-950 truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {PRIZE_TYPE_LABELS[p.prizeType]} · Stock: {p.availableQty}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        disabled={!canManageProbs}
                        value={probDraft[p.id] ?? 0}
                        onChange={(e) =>
                          setProbDraft((prev) => ({
                            ...prev,
                            [p.id]: Math.max(0, Math.min(100, Number(e.target.value || 0))),
                          }))
                        }
                        className="w-24 h-9 px-2.5 text-right font-mono tabular-nums text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
                      />
                      <span className="text-xs font-mono text-slate-500">%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {canManageProbs && activePrizes.length > 0 && (
              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nombre de versión</label>
                  <input
                    type="text"
                    value={probLabel}
                    onChange={(e) => setProbLabel(e.target.value)}
                    placeholder="Ej. Campaña Diciembre"
                    className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
                  <input
                    type="text"
                    value={probNotes}
                    onChange={(e) => setProbNotes(e.target.value)}
                    placeholder="Motivo del cambio"
                    className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-slate-900"
                  />
                </div>
                <button
                  type="button"
                  disabled={!probValid || savingProbs}
                  onClick={() => void handleSaveProbabilities()}
                  className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition cursor-pointer whitespace-nowrap"
                >
                  {savingProbs ? 'Guardando...' : 'Guardar Versión'}
                </button>
              </div>
            )}
          </div>

          {/* Version History */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950">Historial de Versiones</h3>
            {versions.length === 0 ? (
              <p className="text-xs text-slate-500">Aún no hay versiones guardadas.</p>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
                {versions.map((v) => (
                  <div key={v.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        v{v.versionNumber} · {v.label}
                      </span>
                      {canManageProbs && (
                        <button
                          type="button"
                          onClick={() => void handleRestoreVersion(v.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                        >
                          <RotateCcw size={12} />
                          <span>Restaurar</span>
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {v.createdBy} · {v.createdAt?.slice(0, 16).replace('T', ' ')}
                    </div>
                    <div className="space-y-0.5 text-[11px] text-slate-700">
                      {(v.snapshot || []).map((s) => (
                        <div key={s.prizeId} className="flex justify-between">
                          <span className="truncate pr-2">{s.name}</span>
                          <span className="font-mono tabular-nums font-semibold">{s.probability}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ESTADÍSTICAS Y TERMINAL DE CANJE ATÓMICO */}
      {subTab === 'estadisticas' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            {/* Top Prizes */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-950">Premios Más Frecuentes</h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  Descuentos entregados: {stats?.totalDiscountDelivered?.toFixed(2) || '0.00'}
                </span>
              </div>
              {!stats || stats.topPrizes.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  Todavía no hay premios reclamados o canjeados en SIRO CLUB.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {stats.topPrizes.map((tp) => {
                    const maxCount = Math.max(1, stats.topPrizes[0].count);
                    const pct = Math.round((tp.count / maxCount) * 100);
                    return (
                      <div key={tp.prizeId} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-900">{tp.prizeName}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {tp.count} asignados · {tp.redeemedCount} canjeados
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Activations Log */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-950">Bitácora de Activaciones y Canjes</h3>
              </div>
              {activations.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">Sin activaciones registradas aún.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2 px-4">Fecha</th>
                        <th className="py-2 px-3">Código</th>
                        <th className="py-2 px-3">Acción</th>
                        <th className="py-2 px-3">Premio / Detalle</th>
                        <th className="py-2 px-4">Usuario</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activations.map((a) => (
                        <tr key={a.id}>
                          <td className="py-2 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {a.createdAt?.slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900">{a.code}</td>
                          <td className="py-2 px-3 font-semibold text-slate-700">{a.action}</td>
                          <td className="py-2 px-3 text-slate-600">
                            {a.prizeName || a.details || '—'}
                          </td>
                          <td className="py-2 px-4 text-slate-500">{a.actor || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Terminal Atómico */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 h-fit">
            <div>
              <h3 className="text-sm font-bold text-slate-950">Consola de Validación y Canje</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Verifica, gira la ruleta o canjea un código de manera atómica evitando duplicados.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Código SIRO CLUB</label>
                <input
                  type="text"
                  value={terminalCode}
                  onChange={(e) => setTerminalCode(e.target.value.toUpperCase())}
                  placeholder="SIRO-XXXX-XXXX"
                  className="w-full h-10 px-3 font-mono text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subtotal venta</label>
                  <input
                    type="number"
                    value={terminalSubtotal}
                    onChange={(e) => setTerminalSubtotal(e.target.value)}
                    className="w-full h-9 px-3 font-mono text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ref. Orden/Factura</label>
                  <input
                    type="text"
                    value={terminalOrderRef}
                    onChange={(e) => setTerminalOrderRef(e.target.value)}
                    placeholder="FAC-001"
                    className="w-full h-9 px-3 font-mono text-xs border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={terminalBusy || !terminalCode.trim()}
                  onClick={() => void handleTerminalValidate()}
                  className="w-full h-9 px-3 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Validar Estado
                </button>
                {canRedeem && (
                  <>
                    <button
                      type="button"
                      disabled={terminalBusy || !terminalCode.trim()}
                      onClick={() => void handleTerminalSpin()}
                      className="w-full h-9 px-3 bg-slate-900 hover:bg-slate-800 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles size={14} />
                      <span>Ejecutar Giro en Servidor</span>
                    </button>
                    <button
                      type="button"
                      disabled={terminalBusy || !terminalCode.trim()}
                      onClick={() => void handleTerminalRedeem()}
                      className="w-full h-9 px-3 bg-emerald-600 hover:bg-emerald-700 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      Canjear Premio en Venta
                    </button>
                  </>
                )}
              </div>

              {terminalResult && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    terminalResult.mode === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  {terminalResult.mode === 'error' ? (
                    <p className="font-medium">{terminalResult.message}</p>
                  ) : terminalResult.mode === 'validate' ? (
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {terminalResult.valid ? 'Código válido' : 'Código no utilizable'} · {terminalResult.effectiveStatus}
                      </p>
                      <p className="text-slate-600">{terminalResult.reason}</p>
                    </div>
                  ) : terminalResult.mode === 'spin' ? (
                    <div className="space-y-1">
                      <p className="font-semibold text-emerald-700">Premio asignado: {terminalResult.prize?.name}</p>
                      <p className="text-slate-600">Estado actual: {terminalResult.code?.status}</p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="font-semibold text-emerald-700">Canje confirmado: {terminalResult.code?.prizeName}</p>
                      <p className="font-mono text-slate-700">
                        Descuento aplicado: {Number(terminalResult.discountAmount || 0).toFixed(2)}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Historial de Código */}
      {historyCode && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950 font-mono">{historyCode.code}</h3>
              <button
                type="button"
                onClick={() => setHistoryCode(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
              {(historyCode.history || []).map((h, i) => (
                <div key={i} className="pt-2">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>{h.action}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {h.at?.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="text-slate-600 mt-0.5">{h.details || h.prizeName || '—'}</div>
                  <div className="text-[11px] text-slate-400">Actor: {h.actor}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmar desactivación */}
      {deactivateTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-950">Desactivar código {deactivateTarget.code}</h3>
            <p className="text-xs text-slate-600">
              Un código desactivado no podrá participar en la ruleta ni canjearse en ventas.
            </p>
            <input
              type="text"
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              placeholder="Motivo de desactivación (opcional)"
              className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeactivateTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeactivate()}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-xl hover:bg-rose-700 cursor-pointer"
              >
                Desactivar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmar eliminación de lote */}
      {deleteBatchTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-950">
                  Eliminar lote de códigos
                </h3>
                <p className="text-xs font-mono text-slate-600 mt-0.5">
                  {deleteBatchTarget.batchId}
                  {deleteBatchTarget.notes ? ` · ${deleteBatchTarget.notes}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={deletingBatch}
                onClick={() => setDeleteBatchTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer disabled:opacity-40"
                aria-label="Cerrar modal"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Esta acción eliminará permanentemente{' '}
              <span className="font-semibold text-slate-950">
                {includeRedeemedInBatchDelete
                  ? deleteBatchTarget.total
                  : deleteBatchTarget.total - deleteBatchTarget.redeemed}
              </span>{' '}
              de los {deleteBatchTarget.total} código(s) del lote y su historial de activaciones.
            </p>

            {deleteBatchTarget.redeemed > 0 && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRedeemedInBatchDelete}
                  onChange={(e) => setIncludeRedeemedInBatchDelete(e.target.checked)}
                  className="mt-0.5 accent-rose-600"
                />
                <span>
                  Incluir también los <strong>{deleteBatchTarget.redeemed}</strong> código(s) ya canjeados
                  (útil si este lote fue solo de pruebas).
                </span>
              </label>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingBatch}
                onClick={() => setDeleteBatchTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-xl cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  deletingBatch ||
                  (!includeRedeemedInBatchDelete &&
                    deleteBatchTarget.total - deleteBatchTarget.redeemed <= 0)
                }
                onClick={() => void handleConfirmDeleteBatch()}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-xl hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {deletingBatch ? 'Eliminando...' : 'Eliminar lote'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Crear / Editar Premio */}
      {prizeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePrize}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {editingPrize ? 'Editar Premio SIRO CLUB' : 'Nuevo Premio SIRO CLUB'}
              </h3>
              <button
                type="button"
                onClick={() => setPrizeModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Nombre del premio *</label>
                <input
                  type="text"
                  required
                  value={prizeForm.name}
                  onChange={(e) => setPrizeForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej. 15% Descuento en Perfumes Árabes"
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Descripción</label>
                <input
                  type="text"
                  value={prizeForm.description}
                  onChange={(e) => setPrizeForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tipo de premio</label>
                <select
                  value={prizeForm.prizeType}
                  onChange={(e) =>
                    setPrizeForm((f) => ({ ...f, prizeType: e.target.value as SiroClubPrizeType }))
                  }
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  {Object.entries(PRIZE_TYPE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Descuento (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={prizeForm.discountPercent}
                  onChange={(e) =>
                    setPrizeForm((f) => ({ ...f, discountPercent: Number(e.target.value || 0) }))
                  }
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Cantidad disponible</label>
                <input
                  type="number"
                  min={0}
                  value={prizeForm.availableQty}
                  onChange={(e) =>
                    setPrizeForm((f) => ({ ...f, availableQty: Number(e.target.value || 0) }))
                  }
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Estado</label>
                <select
                  value={prizeForm.status}
                  onChange={(e) =>
                    setPrizeForm((f) => ({ ...f, status: e.target.value as 'ACTIVO' | 'INACTIVO' }))
                  }
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="ACTIVO">Activo</option>
                  <option value="INACTIVO">Inactivo</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Inicio vigencia (opcional)</label>
                <input
                  type="date"
                  value={prizeForm.startsAt}
                  onChange={(e) => setPrizeForm((f) => ({ ...f, startsAt: e.target.value }))}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Fin vigencia (opcional)</label>
                <input
                  type="date"
                  value={prizeForm.endsAt}
                  onChange={(e) => setPrizeForm((f) => ({ ...f, endsAt: e.target.value }))}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPrizeModalOpen(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 cursor-pointer"
              >
                Guardar Premio
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Eliminar Premio */}
      {deletePrizeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-950">Eliminar premio "{deletePrizeTarget.name}"</h3>
            <p className="text-xs text-slate-600">
              Recuerda ajustar la distribución de probabilidades al 100% si estaba activo.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletePrizeTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeletePrize()}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-xl hover:bg-rose-700 cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
