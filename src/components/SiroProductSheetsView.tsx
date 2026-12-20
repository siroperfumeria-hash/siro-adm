import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Droplets,
  ExternalLink,
  Eye,
  FileText,
  FolderKanban,
  ImagePlus,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Product,
  SiroAttribute,
  SiroCategory,
  SiroCollection,
} from '../types';
import { siroApiFetch, uploadSiroImageFile } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';
import type { TabType } from './TopCorporateBar';

type CatalogStatus = 'borrador' | 'publicado' | 'archivado';
type EditorSection = 'general' | 'olfativa' | 'imagenes' | 'organizacion' | 'vista_previa';

interface ProductSheetItem extends Product {
  catalogStatus: CatalogStatus;
  collectionIds: string[];
  collections: string[];
  categories: string[];
  mainAccords: string[];
  recommendedSeason: string[];
  usageOccasion: string[];
  tags: string[];
  galleryImages: string[];
}

interface CatalogSuggestions {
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

interface SiroProductSheetsViewProps {
  products: Product[];
  onRefreshProducts: () => void;
  onNavigateTab?: (tab: TabType) => void;
}

const DEFAULT_SUGGESTIONS: CatalogSuggestions = {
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

const CONCENTRATION_BADGE_MAP: Record<string, string> = {
  'Extrait de Parfum': 'Extrait',
  'Eau de Parfum (EDP)': 'EDP',
  'Eau de Toilette (EDT)': 'EDT',
  'Eau de Cologne': 'EDC',
  Elixir: 'Elixir',
  'Body Mist': 'Mist',
};

const STATUS_META: Record<
  CatalogStatus,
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

function normalizeStatus(p: Partial<Product>): CatalogStatus {
  const cat = String(p.catalogStatus || '').trim().toLowerCase();
  if (cat === 'borrador' || cat === 'publicado' || cat === 'archivado') return cat;
  const prod = String(p.productStatus || '').trim().toLowerCase();
  if (prod === 'borrador') return 'borrador';
  if (prod === 'archivado') return 'archivado';
  return 'publicado';
}

function parseCsvNotes(text?: string): string[] {
  if (!text) return [];
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseSizeMlFromProduct(p: Partial<Product>): string {
  if (p.sizeMl !== undefined && p.sizeMl !== null && Number(p.sizeMl) > 0) {
    return String(Math.round(Number(p.sizeMl)));
  }
  if (p.size) {
    const m = /(\d+(?:\.\d+)?)/.exec(String(p.size));
    if (m) return String(Math.round(Number(m[1])));
  }
  return '100';
}

function buildFallbackSvgDataUrl(label = 'SIRO'): string {
  const safe = String(label || 'SIRO').slice(0, 12).replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><rect width="320" height="320" fill="#F8FAFC"/><rect x="108" y="88" width="104" height="156" rx="14" fill="#E2E8F0" stroke="#CBD5E1" stroke-width="2"/><rect x="132" y="54" width="56" height="34" rx="6" fill="#0F172A"/><text x="160" y="172" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="#475569">${safe}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

interface SheetDraft {
  name: string;
  brand: string;
  gender: string;
  sizeMl: string;
  size: string;
  concentration: string;
  description: string;
  olfactoryFamily: string;
  topNotes: string;
  heartNotes: string;
  baseNotes: string;
  mainAccords: string[];
  recommendedSeason: string[];
  usageOccasion: string[];
  mainImage: string;
  galleryImages: string[];
  category: string;
  categories: string[];
  collectionIds: string[];
  customCollections: string[];
  tags: string[];
  catalogStatus: CatalogStatus;
  customAttributes: Record<string, any>;
}

function draftFromSheet(sheet: ProductSheetItem, allCols: SiroCollection[]): SheetDraft {
  const colIds = new Set<string>(Array.isArray(sheet.collectionIds) ? sheet.collectionIds : []);
  const customCols: string[] = [];
  const colNames = new Set(allCols.map((c) => c.name.trim().toLowerCase()));
  for (const name of sheet.collections || []) {
    const matched = allCols.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (matched) {
      colIds.add(matched.id);
    } else if (name.trim() && !colNames.has(name.trim().toLowerCase())) {
      customCols.push(name.trim());
    }
  }
  const mlStr = parseSizeMlFromProduct(sheet);
  const categories = Array.from(
    new Set(
      [sheet.category, ...(Array.isArray(sheet.categories) ? sheet.categories : [])]
        .map((x) => String(x || '').trim())
        .filter(Boolean)
    )
  );
  return {
    name: sheet.name || '',
    brand: sheet.brand || 'SIRO',
    gender: sheet.gender || 'Unisex',
    sizeMl: mlStr,
    size: sheet.size || (mlStr ? `${mlStr} ml` : ''),
    concentration: sheet.concentration || 'Eau de Parfum (EDP)',
    description: sheet.description || '',
    olfactoryFamily: sheet.olfactoryFamily || '',
    topNotes: sheet.topNotes || '',
    heartNotes: sheet.heartNotes || '',
    baseNotes: sheet.baseNotes || '',
    mainAccords: Array.isArray(sheet.mainAccords) ? sheet.mainAccords : [],
    recommendedSeason: Array.isArray(sheet.recommendedSeason) ? sheet.recommendedSeason : [],
    usageOccasion: Array.isArray(sheet.usageOccasion) ? sheet.usageOccasion : [],
    mainImage: sheet.mainImage || '',
    galleryImages: Array.isArray(sheet.galleryImages) ? sheet.galleryImages : [],
    category: sheet.category || categories[0] || 'Perfumería',
    categories: categories.length > 0 ? categories : ['Perfumería'],
    collectionIds: Array.from(colIds),
    customCollections: customCols,
    tags: Array.isArray(sheet.tags) ? sheet.tags : [],
    catalogStatus: normalizeStatus(sheet),
    customAttributes:
      sheet.customAttributes && typeof sheet.customAttributes === 'object'
        ? { ...sheet.customAttributes }
        : {},
  };
}

export default function SiroProductSheetsView({
  products,
  onRefreshProducts,
  onNavigateTab,
}: SiroProductSheetsViewProps) {
  const { can } = useUserPermissions();
  const canEdit = can('fichas_productos.editar') || can('productos.editar') || can('inventario.crear');
  const canPublish =
    can('fichas_productos.publicar') || can('fichas_productos.editar') || can('productos.editar') || can('inventario.crear');

  const [sheets, setSheets] = useState<ProductSheetItem[]>([]);
  const [collections, setCollections] = useState<SiroCollection[]>([]);
  const [categories, setCategories] = useState<SiroCategory[]>([]);
  const [attributes, setAttributes] = useState<SiroAttribute[]>([]);
  const [suggestions, setSuggestions] = useState<CatalogSuggestions>(DEFAULT_SUGGESTIONS);
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string>('');
  const [activeSection, setActiveSection] = useState<EditorSection>('general');
  const [draft, setDraft] = useState<SheetDraft | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  // Filters for left perfume catalog list
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | CatalogStatus>('todos');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');

  // Inputs for adding custom values inline
  const [newAccord, setNewAccord] = useState('');
  const [newSeason, setNewSeason] = useState('');
  const [newOccasion, setNewOccasion] = useState('');
  const [newTag, setNewTag] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');

  // Image gallery & preview states
  const [uploadingImg, setUploadingImg] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [previewImgIdx, setPreviewImgIdx] = useState(0);

  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const replaceInputRef = useRef<{ index: number | 'main' | null }>({ index: null });
  const fileReplaceRef = useRef<HTMLInputElement | null>(null);

  const loadSheets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await siroApiFetch<{
        sheets: ProductSheetItem[];
        collections: SiroCollection[];
        categories: SiroCategory[];
        attributes: SiroAttribute[];
        suggestions?: Partial<CatalogSuggestions>;
      }>('/api/siro/product-sheets');

      const loadedSheets = Array.isArray(res?.sheets) ? res.sheets : [];
      const loadedCols = Array.isArray(res?.collections) ? res.collections : [];
      setSheets(loadedSheets);
      setCollections(loadedCols);
      setCategories(Array.isArray(res?.categories) ? res.categories : []);
      setAttributes(Array.isArray(res?.attributes) ? res.attributes : []);
      if (res?.suggestions) {
        setSuggestions({
          brands: res.suggestions.brands?.length ? res.suggestions.brands : DEFAULT_SUGGESTIONS.brands,
          olfactoryFamilies: res.suggestions.olfactoryFamilies?.length
            ? res.suggestions.olfactoryFamilies
            : DEFAULT_SUGGESTIONS.olfactoryFamilies,
          notes: res.suggestions.notes?.length ? res.suggestions.notes : DEFAULT_SUGGESTIONS.notes,
          mainAccords: res.suggestions.mainAccords?.length
            ? res.suggestions.mainAccords
            : DEFAULT_SUGGESTIONS.mainAccords,
          recommendedSeasons: res.suggestions.recommendedSeasons?.length
            ? res.suggestions.recommendedSeasons
            : DEFAULT_SUGGESTIONS.recommendedSeasons,
          usageOccasions: res.suggestions.usageOccasions?.length
            ? res.suggestions.usageOccasions
            : DEFAULT_SUGGESTIONS.usageOccasions,
          concentrations: res.suggestions.concentrations?.length
            ? res.suggestions.concentrations
            : DEFAULT_SUGGESTIONS.concentrations,
          tags: res.suggestions.tags?.length ? res.suggestions.tags : DEFAULT_SUGGESTIONS.tags,
          categories: res.suggestions.categories?.length
            ? res.suggestions.categories
            : DEFAULT_SUGGESTIONS.categories,
        });
      }
      setSelectedId((prev) => {
        if (prev && loadedSheets.some((s) => s.id === prev)) return prev;
        return loadedSheets[0]?.id || '';
      });
    } catch {
      const fallback: ProductSheetItem[] = products.map((p) => ({
        ...p,
        catalogStatus: normalizeStatus(p),
        collectionIds: [],
        collections: Array.isArray(p.collections)
          ? p.collections
          : p.collection
          ? [p.collection]
          : [],
        categories: Array.isArray(p.categories) && p.categories.length ? p.categories : [p.category || 'Perfumería'],
        mainAccords: Array.isArray(p.mainAccords) ? p.mainAccords : [],
        recommendedSeason: Array.isArray(p.recommendedSeason) ? p.recommendedSeason : [],
        usageOccasion: Array.isArray(p.usageOccasion) ? p.usageOccasion : [],
        tags: Array.isArray(p.tags) ? p.tags : [],
        galleryImages: Array.isArray(p.galleryImages) ? p.galleryImages : [],
      }));
      setSheets(fallback);
      setSelectedId((prev) => prev || fallback[0]?.id || '');
    } finally {
      setLoading(false);
    }
  }, [products]);

  useEffect(() => {
    void loadSheets();
  }, [loadSheets]);

  useSiroRealtime(['products', 'collections', 'categories', 'attributes'], () => {
    if (!isDirty) {
      void loadSheets();
    }
  });

  const selectedSheet = useMemo(
    () => sheets.find((s) => s.id === selectedId) || null,
    [sheets, selectedId]
  );

  // Sync draft when switching selected perfume (or after clean server reload)
  useEffect(() => {
    if (!selectedSheet) {
      setDraft(null);
      setIsDirty(false);
      return;
    }
    if (!isDirty) {
      setDraft(draftFromSheet(selectedSheet, collections));
      setPreviewImgIdx(0);
    }
  }, [selectedSheet, collections, isDirty]);

  const handleSelectPerfume = (id: string) => {
    setSelectedId(id);
    setIsDirty(false);
    setPreviewImgIdx(0);
    setBanner(null);
    const nextSheet = sheets.find((s) => s.id === id);
    if (nextSheet) {
      setDraft(draftFromSheet(nextSheet, collections));
    }
  };

  const updateDraft = (updater: (prev: SheetDraft) => SheetDraft) => {
    setDraft((prev) => {
      if (!prev) return prev;
      setIsDirty(true);
      return updater(prev);
    });
  };

  const counts = useMemo(() => {
    let publicados = 0;
    let borradores = 0;
    let archivados = 0;
    for (const s of sheets) {
      const st = normalizeStatus(s);
      if (st === 'publicado') publicados++;
      else if (st === 'borrador') borradores++;
      else archivados++;
    }
    return { total: sheets.length, publicados, borradores, archivados };
  }, [sheets]);

  const filteredSheets = useMemo(() => {
    const query = q.trim().toLowerCase();
    return sheets.filter((s) => {
      const st = normalizeStatus(s);
      if (statusFilter !== 'todos' && st !== statusFilter) return false;
      if (brandFilter && (s.brand || 'SIRO') !== brandFilter) return false;
      if (
        collectionFilter &&
        !(s.collectionIds || []).includes(collectionFilter) &&
        !(s.collections || []).some((c) => c === collectionFilter)
      ) {
        return false;
      }
      if (!query) return true;
      return [
        s.name,
        s.code,
        s.brand,
        s.olfactoryFamily,
        s.topNotes,
        s.heartNotes,
        s.baseNotes,
        ...(s.tags || []),
        ...(s.collections || []),
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(query));
    });
  }, [sheets, q, statusFilter, brandFilter, collectionFilter]);

  const handleSaveSheet = async (overrideStatus?: CatalogStatus) => {
    if (!selectedSheet || !draft) return;
    if (!draft.name.trim()) {
      setBanner({ type: 'error', text: 'El nombre del perfume es obligatorio.' });
      setActiveSection('general');
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const effectiveStatus = overrideStatus || draft.catalogStatus;
      const numericMl = Number(draft.sizeMl);
      const sizeMlVal = Number.isFinite(numericMl) && numericMl > 0 ? Math.round(numericMl) : undefined;
      const sizeText =
        draft.size.trim() || (sizeMlVal ? `${sizeMlVal} ml` : selectedSheet.size || '100 ml');

      const collectionNamesForPayload = [
        ...draft.collectionIds
          .map((cid) => collections.find((c) => c.id === cid)?.name)
          .filter((n): n is string => Boolean(n)),
        ...draft.customCollections,
      ];

      await siroApiFetch(`/api/siro/product-sheets/${encodeURIComponent(selectedSheet.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: draft.name.trim(),
          brand: draft.brand.trim() || 'SIRO',
          gender: draft.gender.trim() || 'Unisex',
          sizeMl: sizeMlVal,
          size: sizeText,
          concentration: draft.concentration.trim(),
          description: draft.description.trim(),
          olfactoryFamily: draft.olfactoryFamily.trim(),
          topNotes: draft.topNotes.trim(),
          heartNotes: draft.heartNotes.trim(),
          baseNotes: draft.baseNotes.trim(),
          mainAccords: draft.mainAccords,
          recommendedSeason: draft.recommendedSeason,
          usageOccasion: draft.usageOccasion,
          mainImage: draft.mainImage.trim(),
          galleryImages: draft.galleryImages,
          category: draft.category.trim() || draft.categories[0] || 'Perfumería',
          categories: draft.categories,
          collectionIds: draft.collectionIds,
          collections: collectionNamesForPayload,
          tags: draft.tags,
          catalogStatus: effectiveStatus,
          customAttributes: draft.customAttributes,
        }),
      });

      setIsDirty(false);
      await loadSheets();
      onRefreshProducts();
      setBanner({
        type: 'ok',
        text:
          effectiveStatus === 'publicado'
            ? `Ficha de "${draft.name.trim()}" guardada y publicada en el catálogo digital.`
            : effectiveStatus === 'borrador'
            ? `Ficha de "${draft.name.trim()}" guardada como borrador (oculta al público).`
            : `Ficha de "${draft.name.trim()}" archivada sin alterar precios ni stock ERP.`,
      });
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error guardando la ficha del producto.' });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (nextStatus: CatalogStatus) => {
    if (!selectedSheet || !draft || !canPublish) return;
    if (isDirty) {
      updateDraft((prev) => ({ ...prev, catalogStatus: nextStatus }));
      await handleSaveSheet(nextStatus);
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await siroApiFetch(`/api/siro/product-sheets/${encodeURIComponent(selectedSheet.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ catalogStatus: nextStatus }),
      });
      await loadSheets();
      onRefreshProducts();
      setBanner({
        type: 'ok',
        text: `Estado de publicación actualizado a "${STATUS_META[nextStatus].label}".`,
      });
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'No se pudo cambiar el estado de publicación.' });
    } finally {
      setSaving(false);
    }
  };

  // Note pyramid helper: toggle individual note in CSV string
  const toggleNoteInField = (field: 'topNotes' | 'heartNotes' | 'baseNotes', note: string) => {
    if (!draft) return;
    const current = parseCsvNotes(draft[field]);
    const exists = current.some((x) => x.toLowerCase() === note.toLowerCase());
    const next = exists
      ? current.filter((x) => x.toLowerCase() !== note.toLowerCase())
      : [...current, note];
    updateDraft((prev) => ({ ...prev, [field]: next.join(', ') }));
  };

  // Multi-select string list helper
  const toggleListItem = (
    field: 'mainAccords' | 'recommendedSeason' | 'usageOccasion' | 'tags' | 'categories',
    val: string
  ) => {
    if (!draft) return;
    const clean = val.trim();
    if (!clean) return;
    updateDraft((prev) => {
      const list = prev[field];
      const exists = list.some((x) => x.toLowerCase() === clean.toLowerCase());
      const next = exists
        ? list.filter((x) => x.toLowerCase() !== clean.toLowerCase())
        : [...list, clean];
      const extra =
        field === 'categories'
          ? { category: next[0] || prev.category || 'Perfumería' }
          : {};
      return { ...prev, [field]: next, ...extra };
    });
  };

  const addListItem = (
    field: 'mainAccords' | 'recommendedSeason' | 'usageOccasion' | 'tags' | 'categories',
    raw: string,
    clearFn: (v: string) => void
  ) => {
    const clean = raw.trim();
    if (!clean || !draft) return;
    updateDraft((prev) => {
      const list = prev[field];
      if (list.some((x) => x.toLowerCase() === clean.toLowerCase())) return prev;
      const next = [...list, clean];
      return {
        ...prev,
        [field]: next,
        ...(field === 'categories' && !prev.category ? { category: clean } : {}),
      };
    });
    clearFn('');
  };

  // Gallery actions
  const handleUploadNewImages = async (files: FileList | null) => {
    if (!files || files.length === 0 || !draft) return;
    setUploadingImg(true);
    setBanner(null);
    try {
      const uploadedUrls: string[] = [];
      for (const file of Array.from(files)) {
        const url = await uploadSiroImageFile(file);
        uploadedUrls.push(url);
      }
      updateDraft((prev) => {
        const nextGallery = Array.from(new Set([...prev.galleryImages, ...uploadedUrls])).slice(0, 12);
        const nextMain = prev.mainImage || nextGallery[0] || '';
        return {
          ...prev,
          mainImage: nextMain,
          galleryImages: nextGallery.filter((u) => u !== nextMain),
        };
      });
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error subiendo imagen.' });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleReplaceUpload = async (file: File | undefined) => {
    const target = replaceInputRef.current.index;
    replaceInputRef.current.index = null;
    if (!file || target === null || !draft) return;
    setUploadingImg(true);
    try {
      const url = await uploadSiroImageFile(file);
      updateDraft((prev) => {
        if (target === 'main') {
          return { ...prev, mainImage: url };
        }
        const nextGallery = [...prev.galleryImages];
        nextGallery[target] = url;
        return { ...prev, galleryImages: nextGallery };
      });
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error reemplazando fotografía.' });
    } finally {
      setUploadingImg(false);
    }
  };

  const promoteToMainImage = (idx: number) => {
    updateDraft((prev) => {
      const chosen = prev.galleryImages[idx];
      if (!chosen) return prev;
      const remaining = prev.galleryImages.filter((_, i) => i !== idx);
      const nextGallery = prev.mainImage ? [prev.mainImage, ...remaining] : remaining;
      return {
        ...prev,
        mainImage: chosen,
        galleryImages: Array.from(new Set(nextGallery)),
      };
    });
  };

  const moveGalleryImage = (from: number, to: number) => {
    updateDraft((prev) => {
      if (to < 0 || to >= prev.galleryImages.length) return prev;
      const copy = [...prev.galleryImages];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      return { ...prev, galleryImages: copy };
    });
  };

  const addImageByUrl = () => {
    const clean = newImageUrl.trim();
    if (!clean || !draft) return;
    updateDraft((prev) => {
      if (!prev.mainImage) {
        return { ...prev, mainImage: clean };
      }
      if (prev.mainImage === clean || prev.galleryImages.includes(clean)) return prev;
      return { ...prev, galleryImages: [...prev.galleryImages, clean].slice(0, 12) };
    });
    setNewImageUrl('');
  };

  const previewPhotos = useMemo(() => {
    if (!draft) return [];
    return Array.from(new Set([draft.mainImage, ...draft.galleryImages].filter(Boolean)));
  }, [draft]);

  const previewCollections = useMemo(() => {
    if (!draft) return [];
    const byId = new Map(collections.map((c) => [c.id, c.name]));
    return [
      ...draft.collectionIds.map((id) => byId.get(id)).filter((n): n is string => Boolean(n)),
      ...draft.customCollections,
    ];
  }, [draft, collections]);

  const activeCategoryChoices = useMemo(() => {
    const set = new Set<string>(suggestions.categories);
    categories.filter((c) => c.isActive !== false).forEach((c) => set.add(c.name));
    if (draft?.category) set.add(draft.category);
    return Array.from(set).sort();
  }, [suggestions.categories, categories, draft?.category]);

  const sectionTabs: { id: EditorSection; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
    { id: 'general', label: '1. Info General', icon: FileText },
    { id: 'olfativa', label: '2. Info Olfativa', icon: Droplets },
    { id: 'imagenes', label: '3. Imágenes', icon: ImagePlus },
    { id: 'organizacion', label: '4. Catálogo', icon: FolderKanban },
    { id: 'vista_previa', label: '5. Vista Previa', icon: Eye },
  ];

  return (
    <div className="space-y-4">
      <input
        ref={fileReplaceRef}
        type="file"
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleReplaceUpload(f);
        }}
      />

      {/* Encabezado ejecutivo del módulo */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Catálogo Digital SIRO · Edición Editorial y Técnica
          </div>
          <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
            Gestor de Fichas de Productos
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl">
            Administra notas olfativas, acordes, galería fotográfica, colecciones múltiples y estado de publicación sin duplicar perfumes ni alterar precios o existencias del ERP.
          </p>
        </div>

        {/* Contadores limpios en tipografía tabular (sin card sandwiches) */}
        <div className="flex flex-wrap items-center gap-4 sm:gap-6 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
          <div>
            <div className="text-[11px] text-slate-500">Publicados</div>
            <div className="text-lg font-bold text-emerald-700 tabular-nums">{counts.publicados}</div>
          </div>
          <div className="h-7 w-px bg-slate-200 hidden sm:block" />
          <div>
            <div className="text-[11px] text-slate-500">Borradores</div>
            <div className="text-lg font-bold text-amber-700 tabular-nums">{counts.borradores}</div>
          </div>
          <div className="h-7 w-px bg-slate-200 hidden sm:block" />
          <div>
            <div className="text-[11px] text-slate-500">Archivados</div>
            <div className="text-lg font-bold text-slate-600 tabular-nums">{counts.archivados}</div>
          </div>
          <button
            type="button"
            onClick={() => void loadSheets()}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualizar
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer shrink-0">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Workspace Maestro-Detalle */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Panel Izquierdo: Selector de Perfumes */}
        <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar perfume, SKU, nota..."
                className="w-full h-9 pl-8 pr-3 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-slate-400"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl text-[11px] font-medium">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'publicado', label: 'Public.' },
                  { id: 'borrador', label: 'Borrad.' },
                  { id: 'archivado', label: 'Archiv.' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStatusFilter(t.id)}
                  className={`py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap ${
                    statusFilter === t.id
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className="h-8 px-2 text-[11px] border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="">Todas las marcas</option>
                {suggestions.brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                value={collectionFilter}
                onChange={(e) => setCollectionFilter(e.target.value)}
                className="h-8 px-2 text-[11px] border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="">Todas colecciones</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
            {loading && sheets.length === 0 ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : filteredSheets.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs text-slate-500">No hay perfumes que coincidan con el filtro.</p>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('productos')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus size={13} /> Crear perfume en Productos
                  </button>
                )}
              </div>
            ) : (
              filteredSheets.map((item) => {
                const active = item.id === selectedId;
                const st = normalizeStatus(item);
                const meta = STATUS_META[st];
                const thumb = item.mainImage || item.galleryImages?.[0] || buildFallbackSvgDataUrl(item.name);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectPerfume(item.id)}
                    className={`w-full text-left p-3 flex items-center gap-3 transition cursor-pointer ${
                      active ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <img
                      src={thumb}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = buildFallbackSvgDataUrl(item.name);
                      }}
                      className="w-11 h-11 rounded-xl object-cover border border-slate-200/60 bg-slate-100 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{item.name}</span>
                        <span
                          className={`text-[10px] font-medium shrink-0 ${
                            active ? 'text-slate-300' : meta.textClass
                          }`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] truncate mt-0.5 ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {item.brand || 'SIRO'} · {item.size || (item.sizeMl ? `${item.sizeMl} ml` : 'Sin ml')}
                      </div>
                      <div className="flex items-center justify-between mt-1 text-[10px] font-mono tabular-nums">
                        <span className={active ? 'text-slate-400' : 'text-slate-400'}>{item.code}</span>
                        <span className={active ? 'text-emerald-300' : 'text-slate-700'}>
                          C$ {Number(item.price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} · {Number(item.stock || 0)} u
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Panel Derecho: Editor por Secciones + Vista Previa */}
        <section className="lg:col-span-8 xl:col-span-9 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {!selectedSheet || !draft ? (
            <div className="p-12 text-center space-y-3">
              <Sparkles size={28} className="mx-auto text-slate-300" />
              <div className="text-sm font-semibold text-slate-900">Selecciona un perfume para editar su ficha</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Desde aquí puedes enriquecer su pirámide olfativa, organizar la galería fotográfica, asignarlo a múltiples colecciones y previsualizarlo antes de publicar.
              </p>
            </div>
          ) : (
            <>
              {/* Barra Superior de Ficha Activa */}
              <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-slate-50/70">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono text-slate-700 font-semibold">{selectedSheet.code}</span>
                    <span>·</span>
                    <span>{draft.brand || 'SIRO'}</span>
                    {isDirty && (
                      <span className="text-amber-700 font-semibold">· Cambios sin guardar</span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold text-slate-950 truncate mt-0.5">
                    {draft.name || selectedSheet.name}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* Selector rápido de publicación */}
                  <div className="inline-flex items-center border border-slate-200 rounded-xl bg-white p-0.5">
                    {(['borrador', 'publicado', 'archivado'] as CatalogStatus[]).map((st) => {
                      const active = draft.catalogStatus === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={!canPublish || saving}
                          onClick={() => void handleQuickStatusChange(st)}
                          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg transition cursor-pointer whitespace-nowrap ${
                            active
                              ? st === 'publicado'
                                ? 'bg-emerald-600 text-white'
                                : st === 'borrador'
                                ? 'bg-amber-500 text-white'
                                : 'bg-slate-700 text-white'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {STATUS_META[st].label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveSection((prev) =>
                        prev === 'vista_previa' ? 'general' : 'vista_previa'
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border cursor-pointer whitespace-nowrap shrink-0 ${
                      activeSection === 'vista_previa'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Eye size={14} /> {activeSection === 'vista_previa' ? 'Volver al Editor' : 'Vista Previa'}
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveSheet()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Save size={14} /> {saving ? 'Guardando...' : 'Guardar Ficha'}
                    </button>
                  )}
                </div>
              </div>

              {/* Pestañas de Secciones de la Ficha */}
              <div className="px-4 sm:px-5 border-b border-slate-200 flex items-center gap-1 overflow-x-auto bg-white">
                {sectionTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveSection(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-3 text-xs font-semibold border-b-2 transition cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-slate-950 text-slate-950'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon size={14} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Contenido de Sección */}
              <div className="p-4 sm:p-6">
                {/* 1. INFORMACIÓN GENERAL */}
                {activeSection === 'general' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nombre del Perfume *
                        </label>
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) => updateDraft((p) => ({ ...p, name: e.target.value }))}
                          placeholder="Ej. SIRO Oud Imperium"
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Marca / Casa Perfumera
                        </label>
                        <input
                          type="text"
                          list="siro-sheet-brands"
                          value={draft.brand}
                          onChange={(e) => updateDraft((p) => ({ ...p, brand: e.target.value }))}
                          placeholder="SIRO"
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl"
                        />
                        <datalist id="siro-sheet-brands">
                          {suggestions.brands.map((b) => (
                            <option key={b} value={b} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Género
                        </label>
                        <select
                          value={draft.gender}
                          onChange={(e) => updateDraft((p) => ({ ...p, gender: e.target.value }))}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl bg-white"
                        >
                          <option value="Unisex">Unisex</option>
                          <option value="Femenino">Femenino</option>
                          <option value="Masculino">Masculino</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Tamaño (ml)
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              min={1}
                              max={2000}
                              value={draft.sizeMl}
                              onChange={(e) => {
                                const ml = e.target.value;
                                updateDraft((p) => ({
                                  ...p,
                                  sizeMl: ml,
                                  size: ml ? `${ml} ml` : p.size,
                                }));
                              }}
                              className="w-full h-9 px-3 pr-9 text-xs font-mono border border-slate-200 rounded-xl"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                              ml
                            </span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Concentración
                          </label>
                          <input
                            type="text"
                            list="siro-sheet-concentrations"
                            value={draft.concentration}
                            onChange={(e) =>
                              updateDraft((p) => ({ ...p, concentration: e.target.value }))
                            }
                            placeholder="EDP, EDT, Parfum..."
                            className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl"
                          />
                          <datalist id="siro-sheet-concentrations">
                            {suggestions.concentrations.map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Descripción Comercial para el Catálogo
                      </label>
                      <textarea
                        rows={4}
                        value={draft.description}
                        onChange={(e) => updateDraft((p) => ({ ...p, description: e.target.value }))}
                        placeholder="Describe el carácter de la fragancia, su estela, duración e historia sensorial para el comprador..."
                        className="w-full p-3 text-xs border border-slate-200 rounded-xl leading-relaxed"
                      />
                    </div>

                    {/* Datos Comerciales y Contables ERP (Solo lectura) */}
                    <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/80 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                          <Lock size={14} className="text-slate-500" />
                          Datos Comerciales y Contables ERP (Solo Referencia)
                        </div>
                        {onNavigateTab && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onNavigateTab('inventario')}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                            >
                              Ajustar stock en Inventario <ExternalLink size={12} />
                            </button>
                            <span className="text-slate-300">·</span>
                            <button
                              type="button"
                              onClick={() => onNavigateTab('productos')}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                            >
                              Precios y Costos ERP <ExternalLink size={12} />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                        <div className="bg-white border border-slate-200 rounded-xl p-3">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Código SKU
                          </div>
                          <div className="text-xs font-mono font-semibold text-slate-900 mt-1 truncate">
                            {selectedSheet.code}
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-3">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Precio Compra
                          </div>
                          <div className="text-xs font-mono font-semibold text-slate-700 tabular-nums mt-1">
                            C$ {Number(selectedSheet.cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-3">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Precio Venta
                          </div>
                          <div className="text-xs font-mono font-bold text-slate-950 tabular-nums mt-1">
                            C$ {Number(selectedSheet.price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-3">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Existencias ERP
                          </div>
                          <div className="text-xs font-mono font-semibold text-slate-900 tabular-nums mt-1">
                            {Number(selectedSheet.stock || 0)} u
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-3">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Estado Producto
                          </div>
                          <div className="text-xs font-semibold text-slate-900 capitalize mt-1">
                            {String(selectedSheet.productStatus || (Number(selectedSheet.stock || 0) > 0 ? 'activo' : 'agotado'))}
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-500">
                        Para proteger la integridad contable, el gestor de fichas nunca modifica costos, precios ni inventario. Esos valores se administran exclusivamente en Compras, Inventario y Productos ERP.
                      </p>
                    </div>
                  </div>
                )}

                {/* 2. INFORMACIÓN OLFATIVA */}
                {activeSection === 'olfativa' && (
                  <div className="space-y-6">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Familia Olfativa
                      </label>
                      <input
                        type="text"
                        list="siro-sheet-families"
                        value={draft.olfactoryFamily}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, olfactoryFamily: e.target.value }))
                        }
                        placeholder="Selecciona una familia existente o escribe una nueva..."
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl"
                      />
                      <datalist id="siro-sheet-families">
                        {suggestions.olfactoryFamilies.map((fam) => (
                          <option key={fam} value={fam} />
                        ))}
                      </datalist>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {suggestions.olfactoryFamilies.map((fam) => {
                          const selected =
                            draft.olfactoryFamily.trim().toLowerCase() === fam.toLowerCase();
                          return (
                            <button
                              key={fam}
                              type="button"
                              onClick={() =>
                                updateDraft((p) => ({ ...p, olfactoryFamily: fam }))
                              }
                              className={`px-2.5 py-1 text-[11px] rounded-lg border transition cursor-pointer ${
                                selected
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {fam}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Pirámide Olfativa */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-100 pt-5">
                      {(
                        [
                          {
                            key: 'topNotes' as const,
                            title: 'Notas de Salida',
                            placeholder: 'Bergamota, Pimienta Rosa, Limón...',
                          },
                          {
                            key: 'heartNotes' as const,
                            title: 'Notas de Corazón',
                            placeholder: 'Rosa Damascena, Jazmín, Cardamomo...',
                          },
                          {
                            key: 'baseNotes' as const,
                            title: 'Notas de Fondo',
                            placeholder: 'Oud, Ámbar, Vainilla, Sándalo...',
                          },
                        ] as const
                      ).map((tier) => {
                        const selectedNotes = parseCsvNotes(draft[tier.key]);
                        return (
                          <div
                            key={tier.key}
                            className="border border-slate-200 rounded-2xl p-3.5 space-y-2.5 bg-slate-50/40"
                          >
                            <label className="block text-xs font-semibold text-slate-900">
                              {tier.title}
                            </label>
                            <input
                              type="text"
                              value={draft[tier.key]}
                              onChange={(e) =>
                                updateDraft((p) => ({ ...p, [tier.key]: e.target.value }))
                              }
                              placeholder={tier.placeholder}
                              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl bg-white"
                            />
                            <div className="text-[10px] text-slate-500">
                              Notas frecuentes (clic para agregar o quitar):
                            </div>
                            <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                              {suggestions.notes.map((note) => {
                                const active = selectedNotes.some(
                                  (x) => x.toLowerCase() === note.toLowerCase()
                                );
                                return (
                                  <button
                                    key={note}
                                    type="button"
                                    onClick={() => toggleNoteInField(tier.key, note)}
                                    className={`px-2 py-0.5 text-[10px] rounded-md border cursor-pointer ${
                                      active
                                        ? 'bg-slate-900 text-white border-slate-900'
                                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {note}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Acordes Principales */}
                    <div className="border-t border-slate-100 pt-5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <label className="text-xs font-semibold text-slate-900">
                          Acordes Principales
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newAccord}
                            onChange={(e) => setNewAccord(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addListItem('mainAccords', newAccord, setNewAccord);
                              }
                            }}
                            placeholder="Nuevo acorde..."
                            className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => addListItem('mainAccords', newAccord, setNewAccord)}
                            className="h-8 px-2.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Agregar
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...suggestions.mainAccords, ...draft.mainAccords])).map(
                          (acc) => {
                            const active = draft.mainAccords.some(
                              (x) => x.toLowerCase() === acc.toLowerCase()
                            );
                            return (
                              <button
                                key={acc}
                                type="button"
                                onClick={() => toggleListItem('mainAccords', acc)}
                                className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                                  active
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {acc}
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>

                    {/* Temporada Recomendada y Ocasión de Uso */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 border-t border-slate-100 pt-5">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-semibold text-slate-900">
                            Temporada Recomendada
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={newSeason}
                              onChange={(e) => setNewSeason(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addListItem('recommendedSeason', newSeason, setNewSeason);
                                }
                              }}
                              placeholder="Otra temporada..."
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded-lg w-32"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                addListItem('recommendedSeason', newSeason, setNewSeason)
                              }
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from(
                            new Set([...suggestions.recommendedSeasons, ...draft.recommendedSeason])
                          ).map((season) => {
                            const active = draft.recommendedSeason.some(
                              (x) => x.toLowerCase() === season.toLowerCase()
                            );
                            return (
                              <button
                                key={season}
                                type="button"
                                onClick={() => toggleListItem('recommendedSeason', season)}
                                className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                                  active
                                    ? 'bg-emerald-700 text-white border-emerald-700'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {season}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-semibold text-slate-900">
                            Ocasión de Uso
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={newOccasion}
                              onChange={(e) => setNewOccasion(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addListItem('usageOccasion', newOccasion, setNewOccasion);
                                }
                              }}
                              placeholder="Otra ocasión..."
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded-lg w-32"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                addListItem('usageOccasion', newOccasion, setNewOccasion)
                              }
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from(
                            new Set([...suggestions.usageOccasions, ...draft.usageOccasion])
                          ).map((occ) => {
                            const active = draft.usageOccasion.some(
                              (x) => x.toLowerCase() === occ.toLowerCase()
                            );
                            return (
                              <button
                                key={occ}
                                type="button"
                                onClick={() => toggleListItem('usageOccasion', occ)}
                                className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                                  active
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {occ}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. GESTIÓN DE IMÁGENES */}
                {activeSection === 'imagenes' && (
                  <div className="space-y-6">
                    {/* Subir o agregar por URL */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border border-slate-200 rounded-2xl p-4 bg-slate-50/70">
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0">
                          <Upload size={14} /> {uploadingImg ? 'Subiendo...' : 'Subir imágenes'}
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                            className="hidden"
                            onChange={(e) => {
                              void handleUploadNewImages(e.target.files);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <span className="text-[11px] text-slate-500">
                          PNG o JPG/JPEG (máx. 2 MB por foto). Se guarda en binario en la base de datos. También puedes arrastrar la galería para reordenar.
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newImageUrl}
                          onChange={(e) => setNewImageUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addImageByUrl();
                            }
                          }}
                          placeholder="Pegar URL de fotografía..."
                          className="h-9 px-3 text-xs border border-slate-200 rounded-xl bg-white w-56"
                        />
                        <button
                          type="button"
                          onClick={addImageByUrl}
                          className="h-9 px-3 text-xs font-semibold border border-slate-200 rounded-xl bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          Agregar URL
                        </button>
                      </div>
                    </div>

                    {/* Imagen Principal */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                      <div className="md:col-span-5 border border-slate-200 rounded-2xl p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                            <Star size={14} className="text-amber-500 fill-amber-500" /> Imagen Principal
                          </span>
                          <span className="text-[11px] text-slate-500">Portada en catálogo</span>
                        </div>
                        <div className="aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
                          <img
                            src={draft.mainImage || buildFallbackSvgDataUrl(draft.name)}
                            alt={draft.name}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = buildFallbackSvgDataUrl(draft.name);
                            }}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              replaceInputRef.current.index = 'main';
                              fileReplaceRef.current?.click();
                            }}
                            className="flex-1 h-8 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Reemplazar foto
                          </button>
                          {draft.mainImage && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft((p) => {
                                  const [nextMain, ...rest] = p.galleryImages;
                                  return {
                                    ...p,
                                    mainImage: nextMain || '',
                                    galleryImages: rest,
                                  };
                                })
                              }
                              className="h-8 px-2.5 text-xs font-semibold text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                              title="Quitar imagen principal"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Galería Secundaria Reordenable */}
                      <div className="md:col-span-7 border border-slate-200 rounded-2xl p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-900">
                            Galería Secundaria ({draft.galleryImages.length})
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Arrastra o usa las flechas para organizar
                          </span>
                        </div>

                        {draft.galleryImages.length === 0 ? (
                          <div className="p-8 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-500">
                            No hay imágenes secundarias todavía. Sube fotografías adicionales para enriquecer la ficha en el catálogo.
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {draft.galleryImages.map((url, idx) => (
                              <div
                                key={`${url.slice(0, 32)}_${idx}`}
                                draggable
                                onDragStart={() => setDragIdx(idx)}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={() => {
                                  if (dragIdx !== null && dragIdx !== idx) {
                                    moveGalleryImage(dragIdx, idx);
                                  }
                                  setDragIdx(null);
                                }}
                                className="border border-slate-200 rounded-xl overflow-hidden bg-white group"
                              >
                                <div className="aspect-square bg-slate-50 relative overflow-hidden">
                                  <img
                                    src={url}
                                    alt={`${draft.name} galería ${idx + 1}`}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      (e.currentTarget as HTMLImageElement).src = buildFallbackSvgDataUrl(draft.name);
                                    }}
                                    className="w-full h-full object-cover"
                                  />
                                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-mono bg-slate-900/80 text-white rounded">
                                    #{idx + 1}
                                  </span>
                                </div>
                                <div className="p-2 flex items-center justify-between gap-1 border-t border-slate-100">
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => moveGalleryImage(idx, idx - 1)}
                                      className="p-1 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30 cursor-pointer"
                                      title="Mover antes"
                                    >
                                      <ArrowLeft size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === draft.galleryImages.length - 1}
                                      onClick={() => moveGalleryImage(idx, idx + 1)}
                                      className="p-1 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30 cursor-pointer"
                                      title="Mover después"
                                    >
                                      <ArrowRight size={12} />
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => promoteToMainImage(idx)}
                                      className="p-1 text-amber-600 hover:bg-amber-50 rounded cursor-pointer"
                                      title="Convertir en imagen principal"
                                    >
                                      <Star size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        replaceInputRef.current.index = idx;
                                        fileReplaceRef.current?.click();
                                      }}
                                      className="p-1 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                                      title="Reemplazar foto"
                                    >
                                      <RefreshCw size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateDraft((p) => ({
                                          ...p,
                                          galleryImages: p.galleryImages.filter((_, i) => i !== idx),
                                        }))
                                      }
                                      className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                      title="Eliminar de galería"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. ORGANIZACIÓN DEL CATÁLOGO */}
                {activeSection === 'organizacion' && (
                  <div className="space-y-6">
                    {/* Categorías y Género */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-2.5">
                        <label className="block text-xs font-semibold text-slate-900">
                          Categoría Principal
                        </label>
                        <select
                          value={draft.category}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateDraft((p) => ({
                              ...p,
                              category: val,
                              categories: Array.from(new Set([val, ...p.categories])),
                            }));
                          }}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl bg-white"
                        >
                          {activeCategoryChoices.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center justify-between gap-2 pt-2">
                          <span className="text-[11px] font-semibold text-slate-700">
                            Categorías adicionales en catálogo
                          </span>
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={newCategory}
                              onChange={(e) => setNewCategory(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addListItem('categories', newCategory, setNewCategory);
                                }
                              }}
                              placeholder="Nueva categoría..."
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded-lg w-32"
                            />
                            <button
                              type="button"
                              onClick={() => addListItem('categories', newCategory, setNewCategory)}
                              className="h-7 px-2 text-[11px] border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {Array.from(new Set([...activeCategoryChoices, ...draft.categories])).map(
                            (cat) => {
                              const active = draft.categories.some(
                                (x) => x.toLowerCase() === cat.toLowerCase()
                              );
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => toggleListItem('categories', cat)}
                                  className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                                    active
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  {cat}
                                </button>
                              );
                            }
                          )}
                        </div>
                      </div>

                      {/* Estado de publicación detallado */}
                      <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/50">
                        <div className="text-xs font-semibold text-slate-900">
                          Estado de Publicación en Catálogo Digital
                        </div>
                        <div className="space-y-2">
                          {(['publicado', 'borrador', 'archivado'] as CatalogStatus[]).map((st) => {
                            const meta = STATUS_META[st];
                            const active = draft.catalogStatus === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                disabled={!canPublish}
                                onClick={() =>
                                  updateDraft((p) => ({ ...p, catalogStatus: st }))
                                }
                                className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
                                  active
                                    ? meta.surfaceClass
                                    : 'bg-white border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${meta.dotClass}`} />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold">{meta.label}</div>
                                  <div className="text-[11px] opacity-80">{meta.helper}</div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Colecciones múltiples sin duplicar registro */}
                    <div className="border-t border-slate-100 pt-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                            <Layers size={14} className="text-slate-600" />
                            Colecciones del Catálogo (Asignación Múltiple)
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Un mismo perfume puede pertenecer a varias colecciones sin duplicar su registro de inventario.
                          </p>
                        </div>
                        {onNavigateTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab('colecciones')}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer shrink-0"
                          >
                            Administrar colecciones <ExternalLink size={12} />
                          </button>
                        )}
                      </div>

                      {collections.length === 0 ? (
                        <div className="p-4 border border-dashed border-slate-200 rounded-xl text-xs text-slate-500">
                          Aún no hay colecciones visuales creadas en el módulo Colecciones.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {collections.map((col) => {
                            const checked = draft.collectionIds.includes(col.id);
                            return (
                              <button
                                key={col.id}
                                type="button"
                                onClick={() =>
                                  updateDraft((p) => ({
                                    ...p,
                                    collectionIds: checked
                                      ? p.collectionIds.filter((id) => id !== col.id)
                                      : [...p.collectionIds, col.id],
                                  }))
                                }
                                className={`text-left p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
                                  checked
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">{col.name}</div>
                                  <div
                                    className={`text-[10px] mt-0.5 ${
                                      checked ? 'text-slate-300' : 'text-slate-500'
                                    }`}
                                  >
                                    {col.isActive ? 'Colección activa' : 'Oculta en vitrina'}
                                  </div>
                                </div>
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                                    checked
                                      ? 'bg-emerald-500 border-emerald-500 text-white'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check size={12} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Etiquetas (Tags) */}
                    <div className="border-t border-slate-100 pt-5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <label className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <Tag size={14} className="text-slate-600" />
                          Etiquetas de Catálogo
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newTag}
                            onChange={(e) => setNewTag(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addListItem('tags', newTag, setNewTag);
                              }
                            }}
                            placeholder="Nueva etiqueta..."
                            className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => addListItem('tags', newTag, setNewTag)}
                            className="h-8 px-2.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Agregar
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...suggestions.tags, ...draft.tags])).map((tag) => {
                          const active = draft.tags.some(
                            (x) => x.toLowerCase() === tag.toLowerCase()
                          );
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleListItem('tags', tag)}
                              className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Atributos dinámicos SIRO */}
                    {attributes.length > 0 && (
                      <div className="border-t border-slate-100 pt-5 space-y-3">
                        <div className="text-xs font-semibold text-slate-900">
                          Atributos Técnicos Dinámicos
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {attributes
                            .filter((a) => a.isActive !== false)
                            .map((attr) => {
                              const currentVal = draft.customAttributes?.[attr.key] ?? '';
                              return (
                                <div key={attr.id}>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    {attr.name}
                                  </label>
                                  {attr.fieldType === 'seleccion_unica' ? (
                                    <select
                                      value={String(currentVal)}
                                      onChange={(e) =>
                                        updateDraft((p) => ({
                                          ...p,
                                          customAttributes: {
                                            ...p.customAttributes,
                                            [attr.key]: e.target.value,
                                          },
                                        }))
                                      }
                                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl bg-white"
                                    >
                                      <option value="">Seleccionar...</option>
                                      {(attr.options || []).map((opt) => (
                                        <option key={opt} value={opt}>
                                          {opt}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type={attr.fieldType === 'numero' || attr.fieldType === 'precio' ? 'number' : 'text'}
                                      value={String(currentVal)}
                                      onChange={(e) =>
                                        updateDraft((p) => ({
                                          ...p,
                                          customAttributes: {
                                            ...p.customAttributes,
                                            [attr.key]: e.target.value,
                                          },
                                        }))
                                      }
                                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-xl"
                                    />
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 5. VISTA PREVIA EN CATÁLOGO DIGITAL SIRO */}
                {activeSection === 'vista_previa' && (
                  <div className="space-y-4">
                    <div
                      className={`px-4 py-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                        STATUS_META[draft.catalogStatus].surfaceClass
                      }`}
                    >
                      <span>
                        <strong>Estado en catálogo: {STATUS_META[draft.catalogStatus].label}.</strong>{' '}
                        {draft.catalogStatus === 'publicado'
                          ? 'Esta ficha se muestra exactamente así en el Catálogo Digital SIRO.'
                          : 'Este perfume está oculto en la API pública hasta cambiar su estado a Publicado.'}
                      </span>
                      {canEdit && isDirty && (
                        <button
                          type="button"
                          onClick={() => void handleSaveSheet()}
                          className="px-3 py-1 bg-slate-900 text-white rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Guardar cambios
                        </button>
                      )}
                    </div>

                    {/* Réplica editorial de la ficha del Catálogo Digital SIRO */}
                    <div className="rounded-2xl border border-stone-200 bg-[#FAF7F2] text-stone-900 p-5 sm:p-8">
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                        {/* Galería izquierda */}
                        <div className="lg:col-span-5 space-y-3">
                          <div className="aspect-[4/5] rounded-2xl overflow-hidden bg-white border border-stone-200/80 flex items-center justify-center">
                            <img
                              src={
                                previewPhotos[previewImgIdx] ||
                                previewPhotos[0] ||
                                buildFallbackSvgDataUrl(draft.name)
                              }
                              alt={draft.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src = buildFallbackSvgDataUrl(draft.name);
                              }}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          {previewPhotos.length > 1 && (
                            <div className="grid grid-cols-5 gap-2">
                              {previewPhotos.map((img, i) => (
                                <button
                                  key={`${img.slice(0, 24)}_${i}`}
                                  type="button"
                                  onClick={() => setPreviewImgIdx(i)}
                                  className={`aspect-square rounded-xl overflow-hidden border-2 cursor-pointer transition ${
                                    previewImgIdx === i
                                      ? 'border-stone-900'
                                      : 'border-transparent opacity-70 hover:opacity-100'
                                  }`}
                                >
                                  <img
                                    src={img}
                                    alt={`${draft.name} vista ${i + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Detalle de tienda derecha */}
                        <div className="lg:col-span-7 space-y-5">
                          <div className="space-y-1.5 border-b border-stone-200 pb-4">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-widest text-stone-500">
                              <span>{draft.brand || 'SIRO'}</span>
                              <span>·</span>
                              <span>{draft.category || 'Perfumería'}</span>
                              <span>·</span>
                              <span>{draft.gender || 'Unisex'}</span>
                            </div>

                            <h3 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-950">
                              {draft.name || selectedSheet.name}
                            </h3>

                            <div className="flex flex-wrap items-baseline justify-between gap-3 pt-2">
                              <div className="text-2xl font-bold font-mono tabular-nums text-stone-950">
                                C$ {Number(selectedSheet.price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </div>
                              <div className="text-xs font-medium text-stone-600">
                                {Number(selectedSheet.stock || 0) > 0
                                  ? `Disponible (${Number(selectedSheet.stock || 0)} u)`
                                  : 'Agotado temporalmente'}
                              </div>
                            </div>

                            <div className="text-xs text-stone-600 pt-1">
                              Presentación:{' '}
                              <span className="font-semibold text-stone-900">
                                {draft.sizeMl ? `${draft.sizeMl} ml` : draft.size || '100 ml'}
                              </span>
                              {draft.concentration ? (
                                <>
                                  {' · '}
                                  <span className="font-semibold text-stone-900">
                                    {CONCENTRATION_BADGE_MAP[draft.concentration] || draft.concentration}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          {draft.description && (
                            <p className="text-xs sm:text-sm text-stone-700 leading-relaxed">
                              {draft.description}
                            </p>
                          )}

                          {/* Pirámide Olfativa */}
                          <div className="bg-white border border-stone-200/80 rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                              <span className="text-xs font-bold uppercase tracking-wider text-stone-900">
                                Arquitectura Olfativa
                              </span>
                              {draft.olfactoryFamily && (
                                <span className="text-xs font-semibold text-stone-700">
                                  Familia: {draft.olfactoryFamily}
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                              <div>
                                <div className="text-[10px] uppercase tracking-wider text-stone-400">
                                  Notas de Salida
                                </div>
                                <div className="font-medium text-stone-900 mt-0.5">
                                  {draft.topNotes || '—'}
                                </div>
                              </div>
                              <div>
                                <div className="text-[10px] uppercase tracking-wider text-stone-400">
                                  Notas de Corazón
                                </div>
                                <div className="font-medium text-stone-900 mt-0.5">
                                  {draft.heartNotes || '—'}
                                </div>
                              </div>
                              <div>
                                <div className="text-[10px] uppercase tracking-wider text-stone-400">
                                  Notas de Fondo
                                </div>
                                <div className="font-medium text-stone-900 mt-0.5">
                                  {draft.baseNotes || '—'}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Acordes, Temporada y Ocasión */}
                          {(draft.mainAccords.length > 0 ||
                            draft.recommendedSeason.length > 0 ||
                            draft.usageOccasion.length > 0) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                              {draft.mainAccords.length > 0 && (
                                <div>
                                  <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1.5">
                                    Acordes Principales
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {draft.mainAccords.map((acc) => (
                                      <span
                                        key={acc}
                                        className="px-2.5 py-1 bg-stone-900 text-white text-[11px] rounded-lg"
                                      >
                                        {acc}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {(draft.recommendedSeason.length > 0 ||
                                draft.usageOccasion.length > 0) && (
                                <div className="space-y-2">
                                  {draft.recommendedSeason.length > 0 && (
                                    <div>
                                      <div className="text-[10px] uppercase tracking-wider text-stone-500">
                                        Temporada Recomendada
                                      </div>
                                      <div className="text-xs font-medium text-stone-800 mt-0.5">
                                        {draft.recommendedSeason.join(' · ')}
                                      </div>
                                    </div>
                                  )}
                                  {draft.usageOccasion.length > 0 && (
                                    <div>
                                      <div className="text-[10px] uppercase tracking-wider text-stone-500">
                                        Ocasión de Uso
                                      </div>
                                      <div className="text-xs font-medium text-stone-800 mt-0.5">
                                        {draft.usageOccasion.join(' · ')}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Colecciones y Etiquetas */}
                          {(previewCollections.length > 0 || draft.tags.length > 0) && (
                            <div className="border-t border-stone-200 pt-3 flex flex-wrap items-center gap-2 text-[11px] text-stone-600">
                              {previewCollections.length > 0 && (
                                <span>
                                  Colecciones:{' '}
                                  <strong className="text-stone-900">
                                    {previewCollections.join(', ')}
                                  </strong>
                                </span>
                              )}
                              {draft.tags.length > 0 && (
                                <span className="text-stone-500">
                                  · {draft.tags.join(' / ')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
