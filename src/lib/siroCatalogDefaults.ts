import type { Product, SiroCategory } from '../types';

export type SiroCatalogStatus = 'borrador' | 'publicado' | 'archivado';

export interface CatalogSuggestions {
  brands: string[];
  olfactoryFamilies: string[];
  notes: string[];
  mainAccords: string[];
  recommendedSeasons: string[];
  usageOccasions: string[];
  concentrations: string[];
  tags: string[];
  categories: string[];
}

export const DEFAULT_CATALOG_SUGGESTIONS: CatalogSuggestions = {
  brands: ['SIRO'],
  olfactoryFamilies: [
    'Amaderada',
    'Ámbar / Oriental',
    'Floral',
    'Cítrica',
    'Gourmand',
    'Aromática Fougère',
    'Especiada',
    'Almizclada',
    'Acuática',
  ],
  notes: [
    'Bergamota',
    'Pomelo',
    'Pimienta Rosa',
    'Cardamomo',
    'Azafrán',
    'Rosa Damascena',
    'Jazmín',
    'Lavanda',
    'Iris',
    'Canela',
    'Oud',
    'Ámbar',
    'Vainilla',
    'Sándalo',
    'Almizcle',
    'Cedro',
    'Pachulí',
    'Cuero',
  ],
  mainAccords: [
    'Amaderado',
    'Ámbar',
    'Vainilla',
    'Especiado Cálido',
    'Floral Blanco',
    'Cítrico',
    'Dulce',
    'Aromático',
    'Atalcado',
    'Cuero',
    'Oud',
  ],
  recommendedSeasons: ['Primavera', 'Verano', 'Otoño', 'Invierno', 'Todo el año'],
  usageOccasions: [
    'Uso Diario',
    'Oficina',
    'Noche / Fiesta',
    'Cita Romántica',
    'Evento Formal',
    'Clima Cálido',
  ],
  concentrations: [
    'Extrait de Parfum',
    'Eau de Parfum (EDP)',
    'Eau de Toilette (EDT)',
    'Eau de Cologne',
    'Elixir',
    'Body Mist',
  ],
  tags: [
    'Best Seller',
    'Nuevo Lanzamiento',
    'Edición Limitada',
    'Larga Duración',
    'Nicho',
    'Árabe',
    'Unisex',
  ],
  categories: ['Perfumería', 'Perfumería Árabe', 'Diseñador', 'Nicho', 'Decants'],
};

export const CATALOG_STATUS_META: Record<
  SiroCatalogStatus,
  { label: string; dotClass: string; textClass: string; surfaceClass: string; helper: string }
> = {
  publicado: {
    label: 'Publicado',
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
    surfaceClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    helper: 'Visible en la API pública del catálogo digital SIRO.',
  },
  borrador: {
    label: 'Borrador',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
    surfaceClass: 'bg-amber-50 border-amber-200 text-amber-800',
    helper: 'Oculto al público. Solo visible dentro de SIRO ADMIN.',
  },
  archivado: {
    label: 'Archivado',
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-600',
    surfaceClass: 'bg-slate-100 border-slate-200 text-slate-700',
    helper: 'Retirado del catálogo público sin borrar historial ERP.',
  },
};

export function normalizeCatalogStatus(p: Partial<Product>): SiroCatalogStatus {
  const cat = String(p.catalogStatus || '').trim().toLowerCase();
  if (cat === 'borrador' || cat === 'publicado' || cat === 'archivado') return cat;
  const prod = String(p.productStatus || '').trim().toLowerCase();
  if (prod === 'borrador') return 'borrador';
  if (prod === 'archivado') return 'archivado';
  return 'publicado';
}

export function parseCsvNotes(text?: string): string[] {
  if (!text) return [];
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseSizeMlFromProduct(p: Partial<Product>): string {
  if (p.sizeMl !== undefined && p.sizeMl !== null && Number(p.sizeMl) > 0) {
    return String(Math.round(Number(p.sizeMl)));
  }
  if (p.size) {
    const m = /(\d+(?:\.\d+)?)/.exec(String(p.size));
    if (m) return String(Math.round(Number(m[1])));
  }
  return '100';
}

export function buildCatalogSuggestions(
  products: Partial<Product>[],
  categories: SiroCategory[] = []
): CatalogSuggestions {
  const addUnique = (set: Set<string>, val?: string) => {
    const v = String(val || '').trim();
    if (v) set.add(v);
  };
  const addList = (set: Set<string>, val?: string | string[]) => {
    if (Array.isArray(val)) val.forEach((x) => addUnique(set, x));
    else if (typeof val === 'string') val.split(',').forEach((x) => addUnique(set, x));
  };

  const brandSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.brands);
  const familySet = new Set(DEFAULT_CATALOG_SUGGESTIONS.olfactoryFamilies);
  const noteSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.notes);
  const accordSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.mainAccords);
  const seasonSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.recommendedSeasons);
  const occasionSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.usageOccasions);
  const concSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.concentrations);
  const tagSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.tags);
  const catSet = new Set(DEFAULT_CATALOG_SUGGESTIONS.categories);

  categories.filter((c) => c.isActive !== false).forEach((c) => addUnique(catSet, c.name));

  for (const p of products) {
    addUnique(brandSet, p.brand);
    addUnique(familySet, p.olfactoryFamily);
    addList(noteSet, p.topNotes);
    addList(noteSet, p.heartNotes);
    addList(noteSet, p.baseNotes);
    addList(accordSet, p.mainAccords);
    addList(seasonSet, p.recommendedSeason);
    addList(occasionSet, p.usageOccasion);
    addUnique(concSet, p.concentration);
    addList(tagSet, p.tags);
    addUnique(catSet, p.category);
    addList(catSet, p.categories);
  }

  return {
    brands: Array.from(brandSet).sort(),
    olfactoryFamilies: Array.from(familySet).sort(),
    notes: Array.from(noteSet).sort(),
    mainAccords: Array.from(accordSet).sort(),
    recommendedSeasons: Array.from(seasonSet),
    usageOccasions: Array.from(occasionSet),
    concentrations: Array.from(concSet),
    tags: Array.from(tagSet).sort(),
    categories: Array.from(catSet).sort(),
  };
}
