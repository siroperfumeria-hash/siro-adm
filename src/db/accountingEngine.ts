/**
 * MOTOR CONTABLE UNIFICADO - REDIRECCIÓN
 * Todas las operaciones contables se ejecutan a través de src/services/accountingEngine.ts.
 * Este archivo se mantiene como fachada para compatibilidad con esquemas anteriores.
 */
import { accountingEngine } from '../services/accountingEngine.ts';

export { accountingEngine };

export interface LineaAsientoInput {
  codigoCuenta: string;
  concepto?: string;
  debe: number;
  haber: number;
}

export interface AsientoInput {
  glosa: string;
  modulo: string;
  referenciaId?: string;
  creadoPor?: string;
  fecha?: string;
  lineas: LineaAsientoInput[];
}

/**
 * Delegación directa al motor contable centralizado
 */
export async function registrarAsientoContableACID(
  _tx: any,
  input: AsientoInput
) {
  try {
    const asientoCreado = accountingEngine.addAsientoDirect({
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `as_${Date.now()}`,
      numeroAsiento: '',
      fecha: input.fecha,
      glosa: input.glosa,
      modulo: input.modulo,
      referenciaId: input.referenciaId,
      creadoPor: input.creadoPor || 'SISTEMA',
      totalDebe: input.lineas.reduce((s, l) => s + (l.debe || 0), 0),
      totalHaber: input.lineas.reduce((s, l) => s + (l.haber || 0), 0),
      estado: 'REGISTRADO',
      lineas: input.lineas.map(l => ({
        codigoCuenta: l.codigoCuenta,
        nombreCuenta: l.concepto || input.glosa,
        concepto: l.concepto || input.glosa,
        debe: l.debe,
        haber: l.haber,
      })),
    });

    return asientoCreado;
  } catch (err: any) {
    throw new Error(err.message || 'Error al registrar asiento contable');
  }
}

