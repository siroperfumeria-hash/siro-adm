/**
 * Validador y Formateador Oficial de Cédula y RUC de Nicaragua
 * Aplica para Personas Naturales (Cédula de 14 caracteres: ###-######-####X)
 * y Personas Jurídicas (RUC de 14 caracteres: J#############).
 */

const LETRAS_CONTROL_MOD23 = 'ABCDEFGHJKLMNPQRSTUVWXY';

export interface RucValidationResult {
  valido: boolean;
  tipo: 'NATURAL' | 'JURIDICA' | 'INVALIDO';
  rucFormateado: string;
  error?: string;
  departamento?: string;
}

// Códigos de departamento oficiales de Nicaragua
const DEPARTAMENTOS_NICARAGUA: Record<string, string> = {
  '001': 'Managua',
  '041': 'Masaya',
  '081': 'Granada',
  '121': 'León',
  '161': 'Estelí',
  '201': 'Madriz',
  '241': 'Nueva Segovia',
  '281': 'Jinotega',
  '321': 'Matagalpa',
  '361': 'Boaco',
  '401': 'Chontales',
  '441': 'Río San Juan',
  '481': 'RACCN (Atlántico Norte)',
  '521': 'RACCS (Atlántico Sur)',
  '561': 'Rivas',
  '601': 'Chinandega',
};

/**
 * Formatea automáticamente el RUC mientras el usuario escribe.
 * Agrega los guiones correspondientes y convierte la letra de control a mayúscula.
 */
export function formatNicaraguaRuc(rawInput: string): string {
  if (!rawInput) return '';
  const clean = rawInput.trim().toUpperCase().replace(/[^0-9A-Z]/g, '');

  if (clean.startsWith('J')) {
    // Persona Jurídica (J031-000000-0000 o J0310000000000)
    if (clean.length <= 4) return clean;
    if (clean.length <= 10) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return `${clean.slice(0, 4)}-${clean.slice(4, 10)}-${clean.slice(10, 14)}`;
  }

  // Persona Natural (001-280490-0004Y)
  if (clean.length <= 3) return clean;
  if (clean.length <= 9) return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  if (clean.length <= 13) return `${clean.slice(0, 3)}-${clean.slice(3, 9)}-${clean.slice(9)}`;
  return `${clean.slice(0, 3)}-${clean.slice(3, 9)}-${clean.slice(9, 13)}${clean.slice(13, 14)}`;
}

/**
 * Valida la estructura y fecha de nacimiento de la Cédula/RUC de Nicaragua
 */
export function validateNicaraguaRuc(input: string): RucValidationResult {
  if (!input || !input.trim()) {
    return { valido: false, tipo: 'INVALIDO', rucFormateado: '', error: 'El RUC o Cédula no puede estar vacío.' };
  }

  const clean = input.trim().toUpperCase().replace(/[^0-9A-Z]/g, '');

  // 1. RUC de Persona Jurídica (14 caracteres iniciando con J)
  if (clean.startsWith('J')) {
    if (clean.length !== 14) {
      return {
        valido: false,
        tipo: 'JURIDICA',
        rucFormateado: formatNicaraguaRuc(clean),
        error: `El RUC jurídico debe tener exactamente 14 caracteres (actual: ${clean.length}). Formato: J031-xxxxxx-xxxx`
      };
    }
    const numeros = clean.slice(1);
    if (!/^\d{13}$/.test(numeros)) {
      return {
        valido: false,
        tipo: 'JURIDICA',
        rucFormateado: formatNicaraguaRuc(clean),
        error: 'El RUC jurídico debe contener la letra J seguida de 13 dígitos numéricos.'
      };
    }

    return {
      valido: true,
      tipo: 'JURIDICA',
      rucFormateado: formatNicaraguaRuc(clean)
    };
  }

  // 2. Cédula de Persona Natural (14 caracteres: 13 dígitos + 1 letra control)
  if (clean.length !== 14) {
    return {
      valido: false,
      tipo: 'NATURAL',
      rucFormateado: formatNicaraguaRuc(clean),
      error: `La Cédula/RUC debe tener 14 caracteres (actual: ${clean.length}). Formato: 001-DDMMAA-####X`
    };
  }

  const depto = clean.slice(0, 3);
  const fechaStr = clean.slice(3, 9);
  const consecutivo = clean.slice(9, 13);
  const letraControl = clean.slice(13, 14);

  if (!/^\d{3}$/.test(depto) || !/^\d{6}$/.test(fechaStr) || !/^\d{4}$/.test(consecutivo) || !/^[A-Z]$/.test(letraControl)) {
    return {
      valido: false,
      tipo: 'NATURAL',
      rucFormateado: formatNicaraguaRuc(clean),
      error: 'Estructura inválida. Debe ser: 3 dígitos municipio + 6 dígitos fecha + 4 dígitos correlativo + 1 letra final.'
    };
  }

  // Validar fecha de nacimiento (DDMMAA)
  const dia = parseInt(fechaStr.slice(0, 2), 10);
  const mes = parseInt(fechaStr.slice(2, 4), 10);

  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) {
    return {
      valido: false,
      tipo: 'NATURAL',
      rucFormateado: formatNicaraguaRuc(clean),
      error: `Fecha de nacimiento inválida en la cédula (Día: ${dia}, Mes: ${mes}). Formato esperado: DDMMAA.`
    };
  }

  const nombreDepto = DEPARTAMENTOS_NICARAGUA[depto] || 'Municipio Nacional';

  return {
    valido: true,
    tipo: 'NATURAL',
    rucFormateado: formatNicaraguaRuc(clean),
    departamento: nombreDepto
  };
}
