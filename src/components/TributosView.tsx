import React, { useState, useEffect } from 'react';
import {
  CreditDebitNote,
  Empleado,
  Invoice,
  PerfilContribuyente,
  Planilla,
  Purchase,
  RetencionFiscal,
} from '../types';
import { authHeaders, safeFetchJson } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { taxCalculationEngine } from '../services/taxCalculationEngine';
import TributosCuotaFijaView from './TributosCuotaFijaView';

interface TributosViewProps {
  purchases?: Purchase[];
  invoices?: Invoice[];
}

function readLocalArray<T>(key: string): T[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function TributosView({ purchases = [], invoices = [] }: TributosViewProps) {
  const { can, canAny } = useUserPermissions();
  const canDeclarar = can('tributos.declarar') || can('tributos.ver');
  const canExport = canAny(['reportes.exportar', 'tributos.declarar', 'tributos.ver']);

  const [periodoInput, setPeriodoInput] = useState(() => new Date().toISOString().slice(0, 7));
  const [perfil, setPerfil] = useState<PerfilContribuyente>(() => taxCalculationEngine.getPerfil());
  const [planillas, setPlanillas] = useState<Planilla[]>(() => {
    const list = readLocalArray<Planilla>('erp_planillas_list');
    return list.length > 0 ? list : readLocalArray<Planilla>('erp_planillas');
  });
  const [empleados, setEmpleados] = useState<Empleado[]>(() => readLocalArray<Empleado>('erp_empleados'));
  const [notasCredito, setNotasCredito] = useState<CreditDebitNote[]>(() =>
    readLocalArray<CreditDebitNote>('pos_credit_debit_notes')
  );
  const [retenciones, setRetenciones] = useState<RetencionFiscal[]>(() =>
    readLocalArray<RetencionFiscal>('erp_retenciones_fiscales')
  );

  useEffect(() => {
    let active = true;
    const syncRemote = async () => {
      try {
        const [plRes, empRes, retRes] = await Promise.all([
          safeFetchJson('/api/planillas').catch(() => null),
          safeFetchJson('/api/personal').catch(() => null),
          safeFetchJson('/api/tributos/retenciones').catch(() => null),
        ]);
        if (!active) return;
        if (Array.isArray(plRes) && plRes.length > 0) setPlanillas(plRes);
        if (Array.isArray(empRes) && empRes.length > 0) setEmpleados(empRes);
        if (Array.isArray(retRes) && retRes.length > 0) {
          // Conservar solo retenciones sufridas en ventas (Cuota Fija no emite retenciones a proveedores)
          const sufridas = retRes.filter(
            (r: RetencionFiscal) =>
              r.tipoRetencion !== 'EMITIDA_A_PROVEEDOR' && !(Boolean(r.compraId) && !r.facturaId && !r.clienteId)
          );
          setRetenciones(sufridas);
        }
      } catch {}
    };
    syncRemote();
    return () => {
      active = false;
    };
  }, []);

  const handleAddRetencionSufrida = (nueva: RetencionFiscal) => {
    setRetenciones((prev) => {
      const next = [nueva, ...prev];
      try {
        localStorage.setItem('erp_retenciones_fiscales', JSON.stringify(next));
      } catch {}
      return next;
    });
    void safeFetchJson('/api/tributos/retenciones', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify(nueva),
    });
  };

  const handleUpdatePerfilSaldos = (patch: Partial<PerfilContribuyente>) => {
    const updated = taxCalculationEngine.setPerfil(patch);
    setPerfil(updated);
    void safeFetchJson('/api/tributos/perfil', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify(updated),
    });
  };

  return (
    <TributosCuotaFijaView
      periodoInput={periodoInput}
      onChangePeriodo={setPeriodoInput}
      invoices={invoices}
      purchases={purchases}
      retenciones={retenciones}
      notasCredito={notasCredito}
      planillas={planillas}
      empleados={empleados}
      perfil={perfil}
      canDeclarar={canDeclarar}
      canExport={canExport}
      onAddRetencionSufrida={handleAddRetencionSufrida}
      onUpdatePerfil={handleUpdatePerfilSaldos}
    />
  );
}
