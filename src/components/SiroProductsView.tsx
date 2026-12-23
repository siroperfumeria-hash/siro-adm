import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Droplets,
  Edit3,
  Eye,
  FileText,
  FolderKanban,
  History,
  ImagePlus,
  Package,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  InventoryMovement,
  Product,
  SiroAttribute,
  SiroCategory,
  SiroCollection,
} from '../types';
import { siroApiFetch, uploadSiroImageFile } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';
import {
  CATALOG_STATUS_META,
  buildCatalogSuggestions,
  normalizeCatalogStatus,
  parseCsvNotes,
  parseSizeMlFromProduct,
  type SiroCatalogStatus,
} from '../lib/siroCatalogDefaults';

type CatalogProduct = Product & { collectionIds?: string[] };
type ModalTab = 'general' | 'olfativa' | 'imagenes' | 'catalogo' | 'vista_previa';

interface ProductFkMovement {
  id: string;
  sourceId?: string;
  type: string;
  quantity: number;
  concept: string;
  reference: string;
  bodega: string;
  date: string;
  productCode: string;
  productName: string;
  linkedByFk: boolean;
}

interface ProductFkDiagnostics {
  error: string;
  code?: string;
  constraint?: string;
  table?: string;
  totalBlockingMovements: number;
  blockingMovements: ProductFkMovement[];
  blockingOtherCounts?: { ajustes: number; ventas: number; compras: number };
  resolutionGuide?: string[];
}

interface SiroProductsViewProps {
  products: Product[];
  onRefreshProducts: () => void;
  onProductDeleted?: (productId: string) => void;
  embedded?: boolean;
  headerActions?: React.ReactNode;
  externalCreateTrigger?: number;
  bodegas?: Array<{ id: string; name: string }>;
}

function appendUniqueTag(list: string[], value: string): string[] {
  const clean = value.trim();
  if (!clean) return list;
  const exists = list.some((x) => x.trim().toLowerCase() === clean.toLowerCase());
  return exists ? list : [...list, clean];
}

function appendCsvToken(current: string, token: string): string {
  const clean = token.trim();
  if (!clean) return current;
  const parts = parseCsvNotes(current);
  if (parts.some((p) => p.toLowerCase() === clean.toLowerCase())) return current;
  return [...parts, clean].join(', ');
}

function toggleCsvToken(current: string, token: string): string {
  const clean = token.trim();
  if (!clean) return current;
  const parts = parseCsvNotes(current);
  const exists = parts.some((p) => p.toLowerCase() === clean.toLowerCase());
  if (exists) {
    return parts.filter((p) => p.toLowerCase() !== clean.toLowerCase()).join(', ');
  }
  return [...parts, clean].join(', ');
}

export default function SiroProductsView({
  products,
  onRefreshProducts,
  onProductDeleted,
  embedded = false,
  headerActions,
  externalCreateTrigger,
  bodegas = [],
}: SiroProductsViewProps) {
  const { can } = useUserPermissions();
  const canCreate = can('productos.crear') || can('inventario.crear');
  const canEdit = can('productos.editar') || can('inventario.crear');
  const canCostos = can('inventario.costos') || can('productos.editar') || can('productos.crear');
  const canPublish =
    can('productos.publicar') || can('fichas_productos.publicar') || can('productos.editar') || can('inventario.crear');
  const canDelete = can('productos.eliminar') || can('inventario.crear');

  const [serverProducts, setServerProducts] = useState<CatalogProduct[]>([]);
  const [serverLoaded, setServerLoaded] = useState(false);
  const serverLoadedRef = useRef(false);
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const [attributes, setAttributes] = useState<SiroAttribute[]>([]);
  const [categories, setCategories] = useState<SiroCategory[]>([]);
  const [collections, setCollections] = useState<SiroCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Filters
  const [q, setQ] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [bodegaFilter, setBodegaFilter] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'todos_activos' | 'activo' | 'borrador' | 'agotado' | 'archivado'>('todos_activos');

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<ModalTab>('general');
  const [modalError, setModalError] = useState<string | null>(null);
  const [missingFieldErrors, setMissingFieldErrors] = useState<Array<{ key: string; label: string; tab: ModalTab }>>([]);
  const [editing, setEditing] = useState<CatalogProduct | null>(null);
  const [previewImgIdx, setPreviewImgIdx] = useState(0);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const createRequestIdRef = useRef<string>('');
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const duplicatingRef = useRef<Set<string>>(new Set());

  // Inline chip inputs inside modal
  const [newAccord, setNewAccord] = useState('');
  const [newSeason, setNewSeason] = useState('');
  const [newOccasion, setNewOccasion] = useState('');
  const [newTag, setNewTag] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const fileReplaceRef = useRef<HTMLInputElement | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<'main' | string | null>(null);

  // History drawer
  const [historyProduct, setHistoryProduct] = useState<CatalogProduct | null>(null);
  const [historyMovements, setHistoryMovements] = useState<InventoryMovement[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Quick price/stock modal
  const [quickTarget, setQuickTarget] = useState<CatalogProduct | null>(null);
  const [quickPrice, setQuickPrice] = useState('');
  const [quickCost, setQuickCost] = useState('');
  const [quickStock, setQuickStock] = useState('');

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<CatalogProduct | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saveFkDiag, setSaveFkDiag] = useState<ProductFkDiagnostics | null>(null);
  const [deleteFkDiag, setDeleteFkDiag] = useState<ProductFkDiagnostics | null>(null);
  const [loadingFkDiag, setLoadingFkDiag] = useState(false);

  const [form, setForm] = useState({
    code: '',
    name: '',
    brand: 'SIRO',
    description: '',
    cost: 0,
    price: 0,
    stock: 0,
    minStock: 5,
    category: 'Perfumería',
    categories: ['Perfumería'] as string[],
    collection: '',
    collectionIds: [] as string[],
    customCollections: [] as string[],
    gender: 'Unisex',
    concentration: '',
    olfactoryFamily: '',
    topNotes: '',
    heartNotes: '',
    baseNotes: '',
    mainAccords: [] as string[],
    recommendedSeason: [] as string[],
    usageOccasion: [] as string[],
    tags: [] as string[],
    sizeMl: '100',
    size: '100 ml',
    bodega: 'Bodega Principal',
    mainImage: '',
    galleryImages: [] as string[],
    productStatus: 'activo' as NonNullable<Product['productStatus']>,
    catalogStatus: 'publicado' as SiroCatalogStatus,
    customAttributes: {} as Record<string, any>,
  });

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, attrRes, catRes, colRes] = await Promise.all([
        siroApiFetch<{ products: CatalogProduct[] }>('/api/siro/products?includeArchived=true'),
        siroApiFetch<{ attributes: SiroAttribute[] }>('/api/siro/attributes'),
        siroApiFetch<{ categories: SiroCategory[] }>('/api/siro/categories'),
        siroApiFetch<{ collections: SiroCollection[] }>('/api/siro/collections'),
      ]);
      setServerProducts(Array.isArray(prodRes?.products) ? prodRes.products : []);
      setServerLoaded(true);
      serverLoadedRef.current = true;
      setAttributes(Array.isArray(attrRes?.attributes) ? attrRes.attributes.filter((a) => a.isActive !== false) : []);
      setCategories(Array.isArray(catRes?.categories) ? catRes.categories.filter((c) => c.isActive !== false) : []);
      setCollections(Array.isArray(colRes?.collections) ? colRes.collections : []);
    } catch {
      if (!serverLoadedRef.current) {
        setServerProducts(productsRef.current as CatalogProduct[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useSiroRealtime(['products', 'inventory', 'attributes', 'categories', 'collections'], () => {
    void loadCatalog();
  });

  const displayProducts: CatalogProduct[] = serverLoaded ? serverProducts : (products as CatalogProduct[]);

  const suggestions = useMemo(
    () => buildCatalogSuggestions(displayProducts, categories),
    [displayProducts, categories]
  );

  const brands = useMemo(
    () => Array.from(new Set(displayProducts.map((p) => p.brand).filter(Boolean) as string[])).sort(),
    [displayProducts]
  );

  const categoryOptions = useMemo(() => {
    const names = new Set<string>(suggestions.categories);
    categories.forEach((c) => names.add(c.name));
    displayProducts.forEach((p) => {
      if (p.category) names.add(p.category);
      if (Array.isArray(p.categories)) p.categories.forEach((c) => c && names.add(c));
    });
    return Array.from(names).sort();
  }, [suggestions.categories, categories, displayProducts]);

  const collectionById = useMemo(() => {
    const map = new Map<string, SiroCollection>();
    collections.forEach((c) => map.set(c.id, c));
    return map;
  }, [collections]);

  const getProductCollectionNames = useCallback(
    (p: CatalogProduct): string[] => {
      const names: string[] = [];
      const add = (n?: string) => {
        const clean = String(n || '').trim();
        if (clean && !names.some((x) => x.toLowerCase() === clean.toLowerCase())) {
          names.push(clean);
        }
      };
      if (p.collection) add(p.collection);
      if (Array.isArray(p.collections)) p.collections.forEach((c) => add(c));
      if (Array.isArray(p.collectionIds)) {
        p.collectionIds.forEach((id) => {
          const found = collectionById.get(id);
          if (found) add(found.name);
        });
      }
      return names;
    },
    [collectionById]
  );

  const filteredProducts = useMemo(() => {
    const query = q.trim().toLowerCase();
    return displayProducts.filter((p) => {
      const st = p.productStatus || (Number(p.stock || 0) <= 0 ? 'agotado' : 'activo');
      if (statusFilter === 'todos_activos') {
        if (st === 'archivado') return false;
      } else if (st !== statusFilter) {
        return false;
      }
      if (brandFilter && (p.brand || '') !== brandFilter) return false;
      if (categoryFilter) {
        const pCats = Array.isArray(p.categories) ? p.categories : [];
        if ((p.category || '') !== categoryFilter && !pCats.includes(categoryFilter)) return false;
      }
      if (collectionFilter) {
        const colNames = getProductCollectionNames(p);
        if (!colNames.some((n) => n.toLowerCase() === collectionFilter.toLowerCase())) return false;
      }
      if (bodegaFilter && (p.bodega || 'Bodega Principal') !== bodegaFilter) return false;
      if (lowStockOnly && Number(p.stock || 0) > Number(p.minStock ?? 5)) return false;
      if (!query) return true;
      const haystack = [
        p.name,
        p.code,
        p.brand,
        p.bodega,
        p.category,
        ...(Array.isArray(p.categories) ? p.categories : []),
        p.concentration,
        p.olfactoryFamily,
        p.topNotes,
        p.heartNotes,
        p.baseNotes,
        ...(Array.isArray(p.mainAccords) ? p.mainAccords : []),
        ...(Array.isArray(p.tags) ? p.tags : []),
        ...getProductCollectionNames(p),
      ];
      return haystack
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(query));
    });
  }, [displayProducts, q, brandFilter, categoryFilter, collectionFilter, bodegaFilter, lowStockOnly, statusFilter, getProductCollectionNames]);

  const resetInlineInputs = () => {
    setNewAccord('');
    setNewSeason('');
    setNewOccasion('');
    setNewTag('');
    setNewCategory('');
    setNewImageUrl('');
    setReplaceTarget(null);
    setModalError(null);
    setMissingFieldErrors([]);
    setSaveFkDiag(null);
  };

  const openCreateModal = useCallback(() => {
    setEditing(null);
    setModalTab('general');
    resetInlineInputs();
    createRequestIdRef.current = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const defaultCat = categoryOptions[0] || 'Perfumería';
    setForm({
      code: '',
      name: '',
      brand: 'SIRO',
      description: '',
      cost: 0,
      price: 0,
      stock: 0,
      minStock: 5,
      category: defaultCat,
      categories: [defaultCat],
      collection: '',
      collectionIds: [],
      customCollections: [],
      gender: 'Unisex',
      concentration: '',
      olfactoryFamily: '',
      topNotes: '',
      heartNotes: '',
      baseNotes: '',
      mainAccords: [],
      recommendedSeason: [],
      usageOccasion: [],
      tags: [],
      sizeMl: '100',
      size: '100 ml',
      bodega: bodegas[0]?.name || 'Bodega Principal',
      mainImage: '',
      galleryImages: [],
      productStatus: 'activo',
      catalogStatus: 'publicado',
      customAttributes: {},
    });
    setModalOpen(true);
  }, [bodegas, categoryOptions]);

  const prevCreateTriggerRef = useRef<number | undefined>(externalCreateTrigger);
  useEffect(() => {
    if (
      externalCreateTrigger !== undefined &&
      prevCreateTriggerRef.current !== externalCreateTrigger &&
      externalCreateTrigger > 0
    ) {
      openCreateModal();
    }
    prevCreateTriggerRef.current = externalCreateTrigger;
  }, [externalCreateTrigger, openCreateModal]);

  const openEditModal = (p: CatalogProduct, initialTab: ModalTab = 'general') => {
    setEditing(p);
    setModalTab(initialTab);
    setPreviewImgIdx(0);
    resetInlineInputs();

    const colIdSet = new Set<string>(Array.isArray(p.collectionIds) ? p.collectionIds.filter(Boolean) : []);
    const customCols: string[] = [];
    const candidateNames: string[] = [];
    if (p.collection) candidateNames.push(p.collection);
    if (Array.isArray(p.collections)) candidateNames.push(...p.collections);

    for (const raw of candidateNames) {
      const clean = String(raw || '').trim();
      if (!clean) continue;
      const byNameOrId = collections.find(
        (c) => c.id === clean || c.name.trim().toLowerCase() === clean.toLowerCase()
      );
      if (byNameOrId) {
        colIdSet.add(byNameOrId.id);
      } else if (!customCols.some((x) => x.toLowerCase() === clean.toLowerCase())) {
        customCols.push(clean);
      }
    }

    const primaryCat = String(p.category || '').trim() || (Array.isArray(p.categories) ? p.categories[0] : '') || 'Perfumería';
    const mergedCats = Array.from(
      new Set([primaryCat, ...(Array.isArray(p.categories) ? p.categories : [])].map((c) => String(c || '').trim()).filter(Boolean))
    );

    const mlStr = parseSizeMlFromProduct(p);
    const sizeText = String(p.size || '').trim() || (mlStr ? `${mlStr} ml` : '100 ml');
    const cleanMain = String(p.mainImage || '').trim();
    const cleanGallery = Array.isArray(p.galleryImages)
      ? Array.from(new Set(p.galleryImages.map((u) => String(u || '').trim()).filter((u) => u && u !== cleanMain)))
      : [];

    setForm({
      code: p.code || '',
      name: p.name || '',
      brand: p.brand || 'SIRO',
      description: p.description || '',
      cost: Number(p.cost || 0),
      price: Number(p.price || 0),
      stock: Number(p.stock || 0),
      minStock: Number(p.minStock || 5),
      category: primaryCat,
      categories: mergedCats,
      collection: p.collection || '',
      collectionIds: Array.from(colIdSet),
      customCollections: customCols,
      gender: p.gender || 'Unisex',
      concentration: p.concentration || '',
      olfactoryFamily: p.olfactoryFamily || '',
      topNotes: p.topNotes || '',
      heartNotes: p.heartNotes || '',
      baseNotes: p.baseNotes || '',
      mainAccords: Array.isArray(p.mainAccords) ? [...p.mainAccords] : [],
      recommendedSeason: Array.isArray(p.recommendedSeason) ? [...p.recommendedSeason] : [],
      usageOccasion: Array.isArray(p.usageOccasion) ? [...p.usageOccasion] : [],
      tags: Array.isArray(p.tags) ? [...p.tags] : [],
      sizeMl: mlStr,
      size: sizeText,
      bodega: p.bodega || 'Bodega Principal',
      mainImage: cleanMain,
      galleryImages: cleanGallery,
      productStatus: p.productStatus || 'activo',
      catalogStatus: normalizeCatalogStatus(p),
      customAttributes: p.customAttributes && typeof p.customAttributes === 'object' ? { ...p.customAttributes } : {},
    });
    setModalOpen(true);
  };

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>, asMain: boolean) => {
    const files = Array.from(e.target.files || []) as File[];
    e.target.value = '';
    if (files.length === 0) return;
    setUploadingImg(true);
    setModalError(null);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const url = await uploadSiroImageFile(file);
        urls.push(url);
      }
      setForm((prev) => {
        if (asMain && urls[0]) {
          const previousMain = prev.mainImage && prev.mainImage !== urls[0] ? [prev.mainImage] : [];
          const rest = urls.slice(1);
          return {
            ...prev,
            mainImage: urls[0],
            galleryImages: Array.from(new Set([...previousMain, ...prev.galleryImages, ...rest]))
              .filter((u) => u && u !== urls[0])
              .slice(0, 12),
          };
        }
        if (!prev.mainImage && urls[0]) {
          const rest = urls.slice(1);
          return {
            ...prev,
            mainImage: urls[0],
            galleryImages: Array.from(new Set([...prev.galleryImages, ...rest]))
              .filter((u) => u && u !== urls[0])
              .slice(0, 12),
          };
        }
        return {
          ...prev,
          galleryImages: Array.from(new Set([...prev.galleryImages, ...urls]))
            .filter((u) => u && u !== prev.mainImage)
            .slice(0, 12),
        };
      });
    } catch (err: any) {
      setModalError(err?.message || 'Error subiendo imagen (solo PNG o JPG/JPEG, máx. 2 MB).');
    } finally {
      setUploadingImg(false);
    }
  };

  const triggerReplaceImage = (target: 'main' | string) => {
    setReplaceTarget(target);
    fileReplaceRef.current?.click();
  };

  const handleReplaceImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = replaceTarget;
    setReplaceTarget(null);
    if (!file || !target) return;
    setUploadingImg(true);
    setModalError(null);
    try {
      const url = await uploadSiroImageFile(file);
      setForm((prev) => {
        if (target === 'main') {
          return {
            ...prev,
            mainImage: url,
            galleryImages: prev.galleryImages.filter((u) => u && u !== url),
          };
        }
        return {
          ...prev,
          galleryImages: Array.from(
            new Set(prev.galleryImages.map((u) => (u === target ? url : u)).filter((u) => u && u !== prev.mainImage))
          ),
        };
      });
    } catch (err: any) {
      setModalError(err?.message || 'Error reemplazando imagen.');
    } finally {
      setUploadingImg(false);
    }
  };

  const addImageByUrl = () => {
    const url = newImageUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/') && !url.startsWith('data:image/')) {
      setModalError('Ingresa una URL válida que empiece con https://, http:// o /api/...');
      return;
    }
    setModalError(null);
    setForm((prev) => {
      if (!prev.mainImage) {
        return { ...prev, mainImage: url, galleryImages: prev.galleryImages.filter((u) => u !== url) };
      }
      if (prev.mainImage === url || prev.galleryImages.includes(url)) return prev;
      return { ...prev, galleryImages: [...prev.galleryImages, url].slice(0, 12) };
    });
    setNewImageUrl('');
  };

  const promoteToMainImage = (url: string) => {
    setForm((prev) => {
      const oldMain = prev.mainImage && prev.mainImage !== url ? [prev.mainImage] : [];
      const others = prev.galleryImages.filter((u) => u && u !== url && u !== prev.mainImage);
      return {
        ...prev,
        mainImage: url,
        galleryImages: [...oldMain, ...others],
      };
    });
  };

  const moveGalleryImage = (index: number, delta: -1 | 1) => {
    setForm((prev) => {
      const list = prev.galleryImages.filter((u) => u && u !== prev.mainImage);
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= list.length) return prev;
      const copy = [...list];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, item);
      return { ...prev, galleryImages: copy };
    });
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current || saving) return;
    const missing: Array<{ key: string; label: string; tab: ModalTab }> = [];

    if (!form.name.trim()) {
      missing.push({ key: 'name', label: 'Nombre del perfume', tab: 'general' });
    }
    const trimmedCode = form.code.trim();
    if (trimmedCode) {
      const dup = displayProducts.find(
        (p) => p.id !== editing?.id && String(p.code || '').trim().toLowerCase() === trimmedCode.toLowerCase()
      );
      if (dup) {
        missing.push({
          key: 'code',
          label: `SKU / Código "${trimmedCode}" (ya existe en otro producto: ${dup.name})`,
          tab: 'general',
        });
      }
    }
    const numPrice = Number(form.price);
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      missing.push({ key: 'price', label: 'Precio de venta válido (número igual o mayor a 0)', tab: 'general' });
    } else if (form.catalogStatus === 'publicado' && numPrice <= 0) {
      missing.push({ key: 'price', label: 'Precio de venta mayor a $0.00 (obligatorio para productos publicados en la web)', tab: 'general' });
    }
    const numCost = Number(form.cost);
    if (!Number.isFinite(numCost) || numCost < 0) {
      missing.push({ key: 'cost', label: 'Precio de compra válido (igual o mayor a 0)', tab: 'general' });
    }
    const numStock = Number(form.stock);
    if (!Number.isFinite(numStock) || numStock < 0) {
      missing.push({ key: 'stock', label: 'Stock actual válido (igual o mayor a 0)', tab: 'general' });
    }
    const numMinStock = Number(form.minStock);
    if (!Number.isFinite(numMinStock) || numMinStock < 0) {
      missing.push({ key: 'minStock', label: 'Stock mínimo válido (igual o mayor a 0)', tab: 'general' });
    }
    if (!form.bodega.trim()) {
      missing.push({ key: 'bodega', label: 'Bodega', tab: 'general' });
    }
    if (!form.category.trim() && form.categories.length === 0) {
      missing.push({ key: 'category', label: 'Al menos una categoría', tab: 'catalogo' });
    }
    for (const attr of attributes) {
      if (!attr.required) continue;
      const val = form.customAttributes[attr.key];
      const isEmpty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && !val.trim()) ||
        (Array.isArray(val) && val.length === 0);
      if (isEmpty) {
        missing.push({
          key: `attr:${attr.key}`,
          label: `Atributo obligatorio: ${attr.name}`,
          tab: 'catalogo',
        });
      }
    }

    if (missing.length > 0) {
      setMissingFieldErrors(missing);
      setSaveFkDiag(null);
      setModalTab(missing[0].tab);
      setModalError(
        editing
          ? 'No se puede actualizar el producto porque faltan o tienen errores los siguientes campos obligatorios:'
          : 'No se puede crear el producto porque faltan o tienen errores los siguientes campos obligatorios:'
      );
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setModalError(null);
    setMissingFieldErrors([]);
    setSaveFkDiag(null);
    setBanner(null);
    try {
      const resolvedColNames: string[] = [];
      for (const id of form.collectionIds) {
        const col = collectionById.get(id);
        if (col && !resolvedColNames.some((x) => x.toLowerCase() === col.name.toLowerCase())) {
          resolvedColNames.push(col.name);
        }
      }
      for (const raw of form.customCollections) {
        const clean = raw.trim();
        if (clean && !resolvedColNames.some((x) => x.toLowerCase() === clean.toLowerCase())) {
          resolvedColNames.push(clean);
        }
      }

      const primaryCat = form.category.trim() || form.categories[0] || 'Perfumería';
      const mergedCategories = Array.from(
        new Set([primaryCat, ...form.categories].map((c) => c.trim()).filter(Boolean))
      );
      const cleanMain = form.mainImage.trim();
      const cleanGallery = Array.from(
        new Set(form.galleryImages.map((u) => u.trim()).filter((u) => u && u !== cleanMain))
      );
      const mlNum = Number(form.sizeMl) > 0 ? Math.round(Number(form.sizeMl)) : null;
      const cleanSize = form.size.trim() || (mlNum ? `${mlNum} ml` : '');

      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        brand: form.brand.trim() || 'SIRO',
        description: form.description,
        cost: Number(form.cost || 0),
        price: Number(form.price || 0),
        stock: Number(form.stock || 0),
        minStock: Number(form.minStock ?? 5),
        bodega: form.bodega.trim() || 'Bodega Principal',
        gender: form.gender || 'Unisex',
        concentration: form.concentration.trim(),
        sizeMl: mlNum,
        size: cleanSize,
        olfactoryFamily: form.olfactoryFamily.trim(),
        topNotes: form.topNotes.trim(),
        heartNotes: form.heartNotes.trim(),
        baseNotes: form.baseNotes.trim(),
        mainAccords: form.mainAccords,
        recommendedSeason: form.recommendedSeason,
        usageOccasion: form.usageOccasion,
        category: primaryCat,
        categories: mergedCategories,
        collection: resolvedColNames[0] || '',
        collections: resolvedColNames,
        collectionIds: form.collectionIds,
        tags: form.tags,
        mainImage: cleanMain,
        galleryImages: cleanGallery,
        productStatus: form.productStatus,
        catalogStatus: form.catalogStatus,
        customAttributes: form.customAttributes,
      };

      if (editing) {
        await siroApiFetch(`/api/siro/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Producto "${payload.name}" y su ficha unificada actualizados.` });
      } else {
        const reqId =
          createRequestIdRef.current ||
          (createRequestIdRef.current = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
        await siroApiFetch('/api/siro/products', {
          method: 'POST',
          body: JSON.stringify({ ...payload, clientRequestId: reqId }),
        });
        createRequestIdRef.current = '';
        setBanner({ type: 'ok', text: `Producto "${payload.name}" registrado con su ficha completa.` });
      }
      setModalOpen(false);
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      const msg = err?.message || 'Error guardando producto.';
      setModalError(msg);
      if (err?.data?.code === 'FK_CONSTRAINT_CONFLICT') {
        setSaveFkDiag(err.data as ProductFkDiagnostics);
      } else if (/foreign key|llave for[aá]nea|movimientos_inventario_producto_id_fkey|23503/i.test(msg)) {
        const lookupId = editing?.id || form.code.trim();
        if (lookupId) {
          try {
            const diag = await siroApiFetch<ProductFkDiagnostics>(
              `/api/siro/products/${encodeURIComponent(lookupId)}/fk-diagnostics?code=${encodeURIComponent(form.code.trim())}`
            );
            setSaveFkDiag(diag);
          } catch {
            // Keep basic modal error
          }
        }
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDuplicate = async (p: Product) => {
    const pid = String(p.id);
    if (duplicatingRef.current.has(pid)) return;
    duplicatingRef.current.add(pid);
    setDuplicatingId(pid);
    try {
      await siroApiFetch(`/api/siro/products/${p.id}/duplicate`, { method: 'POST' });
      setBanner({ type: 'ok', text: `Producto "${p.name}" duplicado como borrador con código único.` });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error duplicando producto.' });
    } finally {
      duplicatingRef.current.delete(pid);
      setDuplicatingId((curr) => (curr === pid ? null : curr));
    }
  };

  const handleToggleArchive = async (p: Product) => {
    const isArchived = p.productStatus === 'archivado';
    try {
      await siroApiFetch(`/api/siro/products/${p.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !isArchived }),
      });
      setBanner({
        type: 'ok',
        text: isArchived ? `Producto "${p.name}" reactivado.` : `Producto "${p.name}" archivado.`,
      });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error actualizando estado.' });
    }
  };

  const inspectDeleteFkDiagnostics = async (target: CatalogProduct) => {
    setLoadingFkDiag(true);
    try {
      const diag = await siroApiFetch<ProductFkDiagnostics>(
        `/api/siro/products/${encodeURIComponent(String(target.id))}/fk-diagnostics?code=${encodeURIComponent(target.code || '')}`
      );
      setDeleteFkDiag(diag);
    } catch {
      setDeleteFkDiag(null);
    } finally {
      setLoadingFkDiag(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const targetId = String(deleteTarget.id);
    const targetName = deleteTarget.name;
    setDeleting(true);
    setDeleteError(null);
    setDeleteFkDiag(null);
    try {
      await siroApiFetch(`/api/siro/products/${encodeURIComponent(targetId)}`, { method: 'DELETE' });
      setServerProducts((prev) => prev.filter((item) => String(item.id) !== targetId));
      setServerLoaded(true);
      serverLoadedRef.current = true;
      setDeleteTarget(null);
      setBanner({ type: 'ok', text: `Producto "${targetName}" eliminado permanentemente.` });
      onProductDeleted?.(targetId);
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      const msg = err?.message || 'Error eliminando producto.';
      setDeleteError(msg);
      setBanner({ type: 'error', text: msg });
      if (err?.data?.code === 'FK_CONSTRAINT_CONFLICT') {
        setDeleteFkDiag(err.data as ProductFkDiagnostics);
      } else if (/foreign key|llave for[aá]nea|movimientos_inventario_producto_id_fkey|23503/i.test(msg)) {
        await inspectDeleteFkDiagnostics(deleteTarget);
      }
    } finally {
      setDeleting(false);
    }
  };

  const openQuickModal = (p: Product) => {
    setQuickTarget(p);
    setQuickPrice(String(p.price ?? 0));
    setQuickCost(String(p.cost ?? 0));
    setQuickStock(String(p.stock ?? 0));
  };

  const handleSaveQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTarget) return;
    try {
      await siroApiFetch(`/api/siro/products/${quickTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          price: Number(quickPrice || 0),
          cost: Number(quickCost || 0),
          stock: Number(quickStock || 0),
        }),
      });
      setQuickTarget(null);
      setBanner({ type: 'ok', text: `Precios y existencias actualizados para "${quickTarget.name}".` });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error en actualización rápida.' });
    }
  };

  const openHistoryDrawer = async (p: Product) => {
    setHistoryProduct(p);
    setLoadingHistory(true);
    try {
      const movs = await siroApiFetch<InventoryMovement[]>('/api/sync/movimientos_inventario');
      const list = Array.isArray(movs)
        ? movs.filter((m) => m.productId === p.id || m.productCode === p.code)
        : [];
      list.sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''));
      setHistoryMovements(list);
    } catch {
      setHistoryMovements([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const renderDynamicAttrInput = (attr: SiroAttribute) => {
    const val = form.customAttributes[attr.key];
    const setVal = (next: any) => {
      setForm((prev) => ({
        ...prev,
        customAttributes: { ...prev.customAttributes, [attr.key]: next },
      }));
      setMissingFieldErrors((prev) => {
        const key = `attr:${attr.key}`;
        if (!prev.some((m) => m.key === key)) return prev;
        const filtered = prev.filter((m) => m.key !== key);
        if (filtered.length === 0) setModalError(null);
        return filtered;
      });
    };

    if (attr.fieldType === 'descripcion') {
      return (
        <textarea
          rows={2}
          required={attr.required}
          value={String(val || '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full p-2.5 border border-slate-200 rounded-xl text-xs"
        />
      );
    }
    if (attr.fieldType === 'numero' || attr.fieldType === 'precio') {
      return (
        <input
          type="number"
          step={attr.fieldType === 'precio' ? '0.01' : 'any'}
          required={attr.required}
          value={val ?? ''}
          onChange={(e) => setVal(e.target.value === '' ? '' : Number(e.target.value))}
          className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl text-xs"
        />
      );
    }
    if (attr.fieldType === 'fecha') {
      return (
        <input
          type="date"
          required={attr.required}
          value={String(val || '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
        />
      );
    }
    if (attr.fieldType === 'seleccion_unica') {
      return (
        <select
          required={attr.required}
          value={String(val || '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white text-xs"
        >
          <option value="">Seleccionar...</option>
          {(attr.options || []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }
    if (attr.fieldType === 'seleccion_multiple') {
      const selected: string[] = Array.isArray(val) ? val : [];
      return (
        <div className="flex flex-wrap gap-2">
          {(attr.options || []).map((opt) => {
            const active = selected.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() =>
                  setVal(active ? selected.filter((x) => x !== opt) : [...selected, opt])
                }
                className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }
    if (attr.fieldType === 'imagen') {
      return (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={String(val || '')}
            onChange={(e) => setVal(e.target.value)}
            placeholder="URL o subir archivo..."
            className="flex-1 h-9 px-3 border border-slate-200 rounded-xl text-xs"
          />
          <label className="px-2.5 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer text-[11px]">
            Subir
            <input
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const url = await uploadSiroImageFile(f);
                setVal(url);
              }}
            />
          </label>
        </div>
      );
    }
    return (
      <input
        type="text"
        required={attr.required}
        value={String(val || '')}
        onChange={(e) => setVal(e.target.value)}
        className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
      />
    );
  };

  return (
    <div className={embedded ? 'space-y-3' : 'space-y-6'}>
      {!embedded && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500">Módulo Unificado · Catálogo Maestro SIRO</div>
            <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
              Productos y Fichas SIRO
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Datos ERP, pirámide y acordes olfativos, galería, categorías, colecciones, vista previa web y publicación en un solo lugar.
            </p>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus size={15} />
              <span>Nuevo Perfume</span>
            </button>
          )}
        </div>
      )}

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            banner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className={`bg-white border border-slate-200 ${embedded ? 'rounded-xl p-3' : 'rounded-2xl p-4'} space-y-2.5`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar nombre, código o notas..."
              className="w-full h-9 pl-8 pr-3 border border-slate-200 rounded-xl text-xs"
            />
          </div>
          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="">Todas las marcas</option>
            {brands.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="">Todas las categorías</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value)}
            className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="">Todas las colecciones</option>
            {collections.map((c) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
          <select
            value={bodegaFilter}
            onChange={(e) => setBodegaFilter(e.target.value)}
            className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="">Todas las bodegas</option>
            {Array.from(
              new Set([
                ...bodegas.map((b) => b.name),
                ...displayProducts.map((p) => p.bodega || 'Bodega Principal'),
              ])
            )
              .filter(Boolean)
              .sort()
              .map((bName) => (
                <option key={bName} value={bName}>{bName}</option>
              ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="todos_activos">Activos / Borrador / Agotados</option>
            <option value="activo">Solo Activos</option>
            <option value="agotado">Agotados</option>
            <option value="borrador">Borradores</option>
            <option value="archivado">Archivados</option>
          </select>
        </div>

        {(embedded || headerActions) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setLowStockOnly((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                  lowStockOnly
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {lowStockOnly ? 'Mostrando stock crítico' : 'Filtrar stock crítico'}
              </button>
              <span className="text-[11px] font-medium text-slate-500">
                {filteredProducts.length} de {displayProducts.length} productos · Guardado directo al servidor y catálogo web
              </span>
            </div>
            {headerActions && <div className="flex flex-wrap items-center gap-1.5">{headerActions}</div>}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading && displayProducts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">Cargando catálogo de perfumes...</div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Package size={28} className="mx-auto text-slate-400" />
            <p className="text-sm font-semibold text-slate-900">Sin perfumes para los filtros seleccionados</p>
            <p className="text-xs text-slate-500">
              Registra tu primer perfume con ficha olfativa, tamaño, costos y galería de fotos.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Perfume</th>
                  <th className="py-2.5 px-3">Marca / Línea</th>
                  <th className="py-2.5 px-3">Familia / Notas</th>
                  <th className="py-2.5 px-3 text-right">Costo</th>
                  <th className="py-2.5 px-3 text-right">Precio</th>
                  <th className="py-2.5 px-3 text-right">Stock</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const stockNum = Number(p.stock || 0);
                  const st = p.productStatus || (stockNum <= 0 ? 'agotado' : 'activo');
                  const catStatus = normalizeCatalogStatus(p);
                  const catMeta = CATALOG_STATUS_META[catStatus];
                  const colNames = getProductCollectionNames(p);
                  const catList = Array.from(
                    new Set([p.category, ...(Array.isArray(p.categories) ? p.categories : [])].filter(Boolean) as string[])
                  );
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                            {p.mainImage ? (
                              <img
                                src={p.mainImage}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Package size={16} className="text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-950 truncate max-w-[220px]">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono truncate max-w-[240px]">
                              {p.code}
                              {p.size ? ` · ${p.size}` : ''}
                              {p.concentration ? ` · ${p.concentration}` : ''}
                              {p.gender ? ` · ${p.gender}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <div className="font-medium">{p.brand || 'SIRO'}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                          {catList[0] || '—'}
                          {catList.length > 1 ? ` +${catList.length - 1}` : ''}
                          {colNames.length > 0 ? ` · ${colNames[0]}${colNames.length > 1 ? ` +${colNames.length - 1}` : ''}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[220px]">
                        <div className="truncate font-medium text-slate-800">
                          {p.olfactoryFamily || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {[p.topNotes, p.heartNotes, p.baseNotes].filter(Boolean).join(' · ') || 'Sin notas'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {canCostos ? `$${Number(p.cost || 0).toFixed(2)}` : '••••'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-950">
                        ${Number(p.price || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openQuickModal(p)}
                          className={`font-bold underline decoration-dotted cursor-pointer ${
                            stockNum <= 0
                              ? 'text-rose-600'
                              : stockNum <= Number(p.minStock || 5)
                              ? 'text-amber-600'
                              : 'text-slate-900'
                          }`}
                          title="Editar precio y stock rápido"
                        >
                          {stockNum}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div
                          className={
                            st === 'activo'
                              ? 'text-emerald-700 font-semibold'
                              : st === 'agotado'
                              ? 'text-rose-700 font-semibold'
                              : st === 'archivado'
                              ? 'text-slate-400'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {st === 'activo'
                            ? 'Activo'
                            : st === 'agotado'
                            ? 'Agotado'
                            : st === 'archivado'
                            ? 'Archivado'
                            : 'Borrador'}
                        </div>
                        <div className={`text-[10px] ${catMeta.textClass}`}>
                          Web: {catMeta.label}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(p, 'vista_previa')}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            title="Vista previa web"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void openHistoryDrawer(p)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            title="Historial de movimientos"
                          >
                            <History size={14} />
                          </button>
                          {(canEdit || canPublish) && (
                            <button
                              type="button"
                              onClick={() => openEditModal(p, 'general')}
                              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 cursor-pointer"
                              title="Editar producto y ficha"
                            >
                              <Edit3 size={14} />
                            </button>
                          )}
                          {canCreate && (
                            <button
                              type="button"
                              disabled={duplicatingId === String(p.id)}
                              onClick={() => void handleDuplicate(p)}
                              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Duplicar con código único"
                            >
                              <Copy size={14} />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void handleToggleArchive(p)}
                              className="p-1.5 rounded-lg text-slate-600 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                              title={st === 'archivado' ? 'Restaurar' : 'Archivar'}
                            >
                              <Archive size={14} />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteFkDiag(null);
                                setDeleteTarget(p);
                              }}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Unified Modal */}
      {modalOpen && (() => {
        const secondaryGallery = form.galleryImages.filter((u) => u && u !== form.mainImage);
        const totalImages = (form.mainImage ? 1 : 0) + secondaryGallery.length;
        const totalOrgCount = form.categories.length + form.collectionIds.length + form.customCollections.length + form.tags.length;
        const tabs: Array<{ id: ModalTab; label: string; icon: React.ReactNode; count?: number }> = [
          { id: 'general', label: 'Info General y ERP', icon: <FileText size={13} /> },
          { id: 'olfativa', label: 'Info Olfativa', icon: <Droplets size={13} /> },
          { id: 'imagenes', label: 'Imágenes', icon: <ImagePlus size={13} />, count: totalImages || undefined },
          { id: 'catalogo', label: 'Catálogo y Atributos', icon: <FolderKanban size={13} />, count: totalOrgCount || undefined },
          { id: 'vista_previa', label: 'Vista Previa', icon: <Eye size={13} /> },
        ];
        const statusMeta = CATALOG_STATUS_META[form.catalogStatus];
        const previewImages = Array.from(
          new Set([form.mainImage, ...secondaryGallery].map((u) => String(u || '').trim()).filter(Boolean))
        );
        const activePreviewImg = previewImages[Math.min(previewImgIdx, Math.max(0, previewImages.length - 1))] || '';
        const previewCollectionNames = Array.from(
          new Set([
            ...form.collectionIds
              .map((id) => collectionById.get(id)?.name || '')
              .filter(Boolean),
            ...form.customCollections.filter(Boolean),
          ])
        );

        const tabLabelMap: Record<ModalTab, string> = {
          general: 'Info General y ERP',
          olfativa: 'Info Olfativa',
          imagenes: 'Imágenes',
          catalogo: 'Catálogo y Atributos',
          vista_previa: 'Vista Previa',
        };
        const hasMissing = (key: string) => missingFieldErrors.some((m) => m.key === key);
        const tabHasMissing = (tabId: ModalTab) => missingFieldErrors.some((m) => m.tab === tabId);
        const clearMissing = (key: string) =>
          setMissingFieldErrors((prev) => {
            if (!prev.some((m) => m.key === key)) return prev;
            const next = prev.filter((m) => m.key !== key);
            if (next.length === 0) setModalError(null);
            return next;
          });

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
            <form
              noValidate
              onSubmit={handleSaveProduct}
              className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl my-auto max-h-[92dvh] flex flex-col overflow-hidden"
            >
              {/* Hidden file input for replacing any single image */}
              <input
                ref={fileReplaceRef}
                type="file"
                accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                className="hidden"
                onChange={(e) => void handleReplaceImageFile(e)}
              />

              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
                <div>
                  <h3 className="text-sm font-bold text-slate-950">
                    {editing ? `Editar Perfume · ${editing.code}` : 'Registrar Nuevo Perfume'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Todos los campos del Gestor de Fichas y del ERP unificados en un solo registro. Los campos marcados con{' '}
                    <span className="text-rose-600 font-bold">*</span> son obligatorios.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                  title="Cerrar"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Tab Navigation */}
              <div className="px-5 pt-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {tabs.map((tab) => {
                  const active = modalTab === tab.id;
                  const errInTab = tabHasMissing(tab.id);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setModalTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'border-emerald-600 text-emerald-700 bg-white rounded-t-lg'
                          : errInTab
                          ? 'border-rose-400 text-rose-700 hover:text-rose-900'
                          : 'border-transparent text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                      {errInTab && (
                        <span
                          className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                          title="Hay campos obligatorios pendientes en esta pestaña"
                        />
                      )}
                      {tab.count !== undefined && (
                        <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-slate-200/80 text-slate-700">
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
                {modalError && (
                  <div className="px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 space-y-2">
                    <div className="flex items-start justify-between gap-2 font-medium">
                      <div className="space-y-1.5">
                        <div>{modalError}</div>
                        {missingFieldErrors.length > 0 && (
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-normal text-rose-900">
                            {missingFieldErrors.map((m) => (
                              <li key={`${m.tab}-${m.key}`}>
                                <span className="font-semibold">{m.label}</span>{' '}
                                <button
                                  type="button"
                                  onClick={() => setModalTab(m.tab)}
                                  className="underline text-rose-700 hover:text-rose-950 cursor-pointer"
                                >
                                  (ir a {tabLabelMap[m.tab]})
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setMissingFieldErrors([]);
                          setSaveFkDiag(null);
                        }}
                        className="cursor-pointer shrink-0"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    {saveFkDiag && (
                      <div className="pt-2 border-t border-rose-200/80 space-y-2 text-[11px] text-rose-900">
                        {saveFkDiag.constraint && (
                          <div className="font-mono text-[10px]">
                            Restricción: <span className="font-semibold">{saveFkDiag.constraint}</span>
                          </div>
                        )}
                        {saveFkDiag.blockingMovements.length > 0 ? (
                          <div className="space-y-1">
                            <div className="font-semibold">
                              Movimientos de inventario a ajustar o desvincular ({saveFkDiag.totalBlockingMovements}):
                            </div>
                            <div className="max-h-36 overflow-y-auto divide-y divide-rose-200/60 bg-white/80 rounded-lg border border-rose-200/80">
                              {saveFkDiag.blockingMovements.map((m) => (
                                <div key={`${m.id}-${m.date}`} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-900 truncate">
                                      {m.type.toUpperCase()} ({m.quantity}) · {m.concept || m.reference || 'Sin concepto'}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-500">
                                      ID: {m.id} · {m.date ? m.date.slice(0, 10) : '—'}
                                      {m.linkedByFk ? ' · Enlazado por FK' : ' · Coincide por código'}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div>No se encontraron movimientos de inventario coincidentes para este producto.</div>
                        )}
                        {saveFkDiag.blockingOtherCounts &&
                          (saveFkDiag.blockingOtherCounts.ajustes > 0 ||
                            saveFkDiag.blockingOtherCounts.ventas > 0 ||
                            saveFkDiag.blockingOtherCounts.compras > 0) && (
                            <div className="text-[10px]">
                              Otras referencias: {saveFkDiag.blockingOtherCounts.ajustes} ajuste(s),{' '}
                              {saveFkDiag.blockingOtherCounts.ventas} línea(s) de venta,{' '}
                              {saveFkDiag.blockingOtherCounts.compras} línea(s) de compra.
                            </div>
                          )}
                        {Array.isArray(saveFkDiag.resolutionGuide) && saveFkDiag.resolutionGuide.length > 0 && (
                          <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                            {saveFkDiag.resolutionGuide.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 1: INFO GENERAL Y ERP */}
                {modalTab === 'general' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700 mb-1">
                        Nombre del perfume <span className="text-rose-600 font-bold">*</span>
                      </label>
                      <input
                        type="text"
                        aria-required="true"
                        value={form.name}
                        onChange={(e) => {
                          setForm((f) => ({ ...f, name: e.target.value }));
                          clearMissing('name');
                        }}
                        placeholder="Ej. Lattafa Khamrah Qahwa EDP 100ml"
                        className={`w-full h-9 px-3 border rounded-xl ${
                          hasMissing('name') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">SKU / Código</label>
                      <input
                        type="text"
                        value={form.code}
                        onChange={(e) => {
                          setForm((f) => ({ ...f, code: e.target.value }));
                          clearMissing('code');
                        }}
                        placeholder="Automático si se omite"
                        className={`w-full h-9 px-3 font-mono border rounded-xl ${
                          hasMissing('code') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Marca</label>
                      <input
                        type="text"
                        list="siro-products-brands"
                        value={form.brand}
                        onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
                        placeholder="SIRO, Lattafa, Dior..."
                        className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                      />
                      <datalist id="siro-products-brands">
                        {suggestions.brands.map((b) => (
                          <option key={b} value={b} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Género</label>
                      <select
                        value={form.gender}
                        onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}
                        className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white"
                      >
                        <option value="Unisex">Unisex</option>
                        <option value="Masculino">Masculino</option>
                        <option value="Femenino">Femenino</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Concentración</label>
                      <input
                        type="text"
                        list="siro-products-concentrations"
                        value={form.concentration}
                        onChange={(e) => setForm((f) => ({ ...f, concentration: e.target.value }))}
                        placeholder="Ej. Eau de Parfum (EDP)"
                        className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                      />
                      <datalist id="siro-products-concentrations">
                        {suggestions.concentrations.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Tamaño (ml)</label>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={form.sizeMl}
                        onChange={(e) => {
                          const ml = e.target.value;
                          setForm((f) => ({
                            ...f,
                            sizeMl: ml,
                            size: ml.trim() ? `${ml.trim()} ml` : f.size,
                          }));
                        }}
                        placeholder="100"
                        className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Etiqueta de tamaño</label>
                      <input
                        type="text"
                        value={form.size}
                        onChange={(e) => setForm((f) => ({ ...f, size: e.target.value }))}
                        placeholder="100 ml / 50 ml / Set 3x30 ml"
                        className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                      />
                    </div>
                    <div className="sm:col-span-3 border-t border-slate-100 pt-3 grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Precio de compra ($)</label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          disabled={!canCostos}
                          value={form.cost}
                          onChange={(e) => {
                            setForm((f) => ({ ...f, cost: Number(e.target.value || 0) }));
                            clearMissing('cost');
                          }}
                          className={`w-full h-9 px-3 font-mono border rounded-xl disabled:bg-slate-50 disabled:text-slate-400 ${
                            hasMissing('cost') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Precio de venta ($) <span className="text-rose-600 font-bold">*</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          aria-required="true"
                          value={form.price}
                          onChange={(e) => {
                            setForm((f) => ({ ...f, price: Number(e.target.value || 0) }));
                            clearMissing('price');
                          }}
                          className={`w-full h-9 px-3 font-mono border rounded-xl ${
                            hasMissing('price') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Stock actual <span className="text-rose-600 font-bold">*</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          aria-required="true"
                          value={form.stock}
                          onChange={(e) => {
                            setForm((f) => ({ ...f, stock: Number(e.target.value || 0) }));
                            clearMissing('stock');
                          }}
                          className={`w-full h-9 px-3 font-mono border rounded-xl ${
                            hasMissing('stock') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Stock mínimo</label>
                        <input
                          type="number"
                          min={0}
                          value={form.minStock}
                          onChange={(e) => {
                            setForm((f) => ({ ...f, minStock: Number(e.target.value || 0) }));
                            clearMissing('minStock');
                          }}
                          className={`w-full h-9 px-3 font-mono border rounded-xl ${
                            hasMissing('minStock') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                          }`}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <label className="block font-medium text-slate-700 mb-1">
                          Bodega <span className="text-rose-600 font-bold">*</span>
                        </label>
                        {bodegas.length > 0 ? (
                          <select
                            aria-required="true"
                            value={form.bodega}
                            onChange={(e) => {
                              setForm((f) => ({ ...f, bodega: e.target.value }));
                              clearMissing('bodega');
                            }}
                            className={`w-full h-9 px-3 border rounded-xl bg-white ${
                              hasMissing('bodega') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                            }`}
                          >
                            {!bodegas.some((b) => b.name === form.bodega) && form.bodega && (
                              <option value={form.bodega}>{form.bodega}</option>
                            )}
                            {bodegas.map((b) => (
                              <option key={b.id} value={b.name}>{b.name}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            aria-required="true"
                            value={form.bodega}
                            onChange={(e) => {
                              setForm((f) => ({ ...f, bodega: e.target.value }));
                              clearMissing('bodega');
                            }}
                            placeholder="Bodega Principal"
                            className={`w-full h-9 px-3 border rounded-xl ${
                              hasMissing('bodega') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                            }`}
                          />
                        )}
                      </div>
                    </div>

                    <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Estado ERP (Inventario / Ventas)</label>
                        <select
                          value={form.productStatus}
                          onChange={(e) => setForm((f) => ({ ...f, productStatus: e.target.value as any }))}
                          className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white"
                        >
                          <option value="activo">Activo</option>
                          <option value="borrador">Borrador</option>
                          <option value="agotado">Agotado</option>
                          <option value="archivado">Archivado</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Estado en Catálogo Digital</label>
                        <select
                          disabled={!canPublish}
                          value={form.catalogStatus}
                          onChange={(e) => setForm((f) => ({ ...f, catalogStatus: e.target.value as SiroCatalogStatus }))}
                          className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          <option value="publicado">Publicado (visible en web)</option>
                          <option value="borrador">Borrador (oculto al público)</option>
                          <option value="archivado">Archivado (retirado de web)</option>
                        </select>
                        <p className="text-[11px] text-slate-500 mt-1">{statusMeta.helper}</p>
                      </div>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block font-medium text-slate-700 mb-1">Descripción comercial</label>
                      <textarea
                        rows={3}
                        maxLength={2500}
                        value={form.description}
                        onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                        placeholder="Describe el carácter del perfume, duración, proyección e inspiración para la ficha del catálogo..."
                        className="w-full p-2.5 border border-slate-200 rounded-xl"
                      />
                    </div>
                  </div>
                )}

                {/* TAB 2: INFO OLFATIVA */}
                {modalTab === 'olfativa' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <label className="block font-medium text-slate-700">Familia olfativa</label>
                      <input
                        type="text"
                        list="siro-products-families"
                        value={form.olfactoryFamily}
                        onChange={(e) => setForm((f) => ({ ...f, olfactoryFamily: e.target.value }))}
                        placeholder="Ej. Ámbar / Oriental"
                        className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                      />
                      <datalist id="siro-products-families">
                        {suggestions.olfactoryFamilies.map((fam) => (
                          <option key={fam} value={fam} />
                        ))}
                      </datalist>
                      <div className="flex flex-wrap gap-1.5">
                        {suggestions.olfactoryFamilies.slice(0, 12).map((fam) => {
                          const active = form.olfactoryFamily.trim().toLowerCase() === fam.toLowerCase();
                          return (
                            <button
                              key={fam}
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, olfactoryFamily: active ? '' : fam }))}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                active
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

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 border-t border-slate-100 pt-3">
                      {([
                        { field: 'topNotes' as const, label: 'Notas de salida', placeholder: 'Bergamota, Cardamomo, Canela' },
                        { field: 'heartNotes' as const, label: 'Notas de corazón', placeholder: 'Lavanda, Praliné, Flores blancas' },
                        { field: 'baseNotes' as const, label: 'Notas de fondo', placeholder: 'Vainilla, Oud, Ámbar, Café' },
                      ]).map(({ field, label, placeholder }) => {
                        const selectedNotes = parseCsvNotes(form[field]).map((n) => n.toLowerCase());
                        return (
                          <div key={field} className="space-y-2">
                            <label className="block font-medium text-slate-700">{label}</label>
                            <input
                              type="text"
                              value={form[field]}
                              onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
                              placeholder={placeholder}
                              className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                            />
                            <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                              {suggestions.notes.slice(0, 18).map((note) => {
                                const active = selectedNotes.includes(note.toLowerCase());
                                return (
                                  <button
                                    key={note}
                                    type="button"
                                    onClick={() =>
                                      setForm((f) => ({
                                        ...f,
                                        [field]: active ? toggleCsvToken(f[field], note) : appendCsvToken(f[field], note),
                                      }))
                                    }
                                    className={`px-2 py-0.5 rounded-md border text-[10px] cursor-pointer ${
                                      active
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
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
                    <div className="border-t border-slate-100 pt-3 space-y-2">
                      <label className="block font-medium text-slate-700">Acordes principales</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newAccord}
                          onChange={(e) => setNewAccord(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setForm((f) => ({ ...f, mainAccords: appendUniqueTag(f.mainAccords, newAccord) }));
                              setNewAccord('');
                            }
                          }}
                          placeholder="Agregar acorde (ej. Especiado Cálido)..."
                          className="flex-1 h-9 px-3 border border-slate-200 rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setForm((f) => ({ ...f, mainAccords: appendUniqueTag(f.mainAccords, newAccord) }));
                            setNewAccord('');
                          }}
                          className="px-3 h-9 border border-slate-200 rounded-xl hover:bg-slate-50 font-medium cursor-pointer"
                        >
                          Agregar
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...suggestions.mainAccords, ...form.mainAccords])).map((acc) => {
                          const active = form.mainAccords.some((x) => x.toLowerCase() === acc.toLowerCase());
                          return (
                            <button
                              key={acc}
                              type="button"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  mainAccords: active
                                    ? f.mainAccords.filter((x) => x.toLowerCase() !== acc.toLowerCase())
                                    : appendUniqueTag(f.mainAccords, acc),
                                }))
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {active && <Check size={11} />}
                              <span>{acc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Temporada y Ocasión */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100 pt-3">
                      <div className="space-y-2">
                        <label className="block font-medium text-slate-700">Temporada recomendada</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newSeason}
                            onChange={(e) => setNewSeason(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                setForm((f) => ({ ...f, recommendedSeason: appendUniqueTag(f.recommendedSeason, newSeason) }));
                                setNewSeason('');
                              }
                            }}
                            placeholder="Otra temporada..."
                            className="flex-1 h-9 px-3 border border-slate-200 rounded-xl"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setForm((f) => ({ ...f, recommendedSeason: appendUniqueTag(f.recommendedSeason, newSeason) }));
                              setNewSeason('');
                            }}
                            className="px-3 h-9 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from(new Set([...suggestions.recommendedSeasons, ...form.recommendedSeason])).map((s) => {
                            const active = form.recommendedSeason.some((x) => x.toLowerCase() === s.toLowerCase());
                            return (
                              <button
                                key={s}
                                type="button"
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    recommendedSeason: active
                                      ? f.recommendedSeason.filter((x) => x.toLowerCase() !== s.toLowerCase())
                                      : appendUniqueTag(f.recommendedSeason, s),
                                  }))
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                  active
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {active && <Check size={11} />}
                                <span>{s}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="block font-medium text-slate-700">Ocasión de uso</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newOccasion}
                            onChange={(e) => setNewOccasion(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                setForm((f) => ({ ...f, usageOccasion: appendUniqueTag(f.usageOccasion, newOccasion) }));
                                setNewOccasion('');
                              }
                            }}
                            placeholder="Otra ocasión..."
                            className="flex-1 h-9 px-3 border border-slate-200 rounded-xl"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setForm((f) => ({ ...f, usageOccasion: appendUniqueTag(f.usageOccasion, newOccasion) }));
                              setNewOccasion('');
                            }}
                            className="px-3 h-9 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from(new Set([...suggestions.usageOccasions, ...form.usageOccasion])).map((occ) => {
                            const active = form.usageOccasion.some((x) => x.toLowerCase() === occ.toLowerCase());
                            return (
                              <button
                                key={occ}
                                type="button"
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    usageOccasion: active
                                      ? f.usageOccasion.filter((x) => x.toLowerCase() !== occ.toLowerCase())
                                      : appendUniqueTag(f.usageOccasion, occ),
                                  }))
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                  active
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {active && <Check size={11} />}
                                <span>{occ}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 3: IMÁGENES */}
                {modalTab === 'imagenes' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">Fotografía Principal y Galería</div>
                        <p className="text-[11px] text-slate-500">
                          Solo PNG o JPG/JPEG (máx. 2 MB por imagen) o agrega una URL directa.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer font-medium">
                          <Upload size={13} />
                          <span>{uploadingImg ? 'Subiendo...' : 'Subir Principal'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                            className="hidden"
                            onChange={(e) => void handleUploadImages(e, true)}
                          />
                        </label>
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer font-medium">
                          <Plus size={13} />
                          <span>Agregar a Galería</span>
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                            className="hidden"
                            onChange={(e) => void handleUploadImages(e, false)}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="flex gap-2">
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
                        placeholder="https://... o pegar URL de imagen"
                        className="flex-1 h-9 px-3 border border-slate-200 rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={addImageByUrl}
                        className="px-3.5 h-9 border border-slate-200 rounded-xl hover:bg-slate-50 font-medium cursor-pointer"
                      >
                        Agregar URL
                      </button>
                    </div>

                    {/* Imagen Principal */}
                    <div className="border border-slate-200 rounded-2xl p-3.5 bg-slate-50/50 space-y-2.5">
                      <div className="text-[11px] font-semibold text-slate-700">Imagen Principal</div>
                      {form.mainImage ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                          <div className="w-28 h-28 rounded-xl border-2 border-emerald-600 overflow-hidden bg-white shrink-0">
                            <img
                              src={form.mainImage}
                              alt="Imagen principal"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="space-y-2 flex-1 min-w-0">
                            <div className="text-[11px] font-mono text-slate-500 truncate">{form.mainImage}</div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => triggerReplaceImage('main')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
                              >
                                <Upload size={12} />
                                <span>Reemplazar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setForm((f) => ({ ...f, mainImage: '' }))}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                              >
                                <Trash2 size={12} />
                                <span>Quitar</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="py-6 text-center text-slate-500 border border-dashed border-slate-300 rounded-xl bg-white">
                          Sin imagen principal todavía. Sube una fotografía o agrega una URL.
                        </div>
                      )}
                    </div>

                    {/* Galería Secundaria */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold text-slate-700">
                        Galería Secundaria ({secondaryGallery.length}/12)
                      </div>
                      {secondaryGallery.length === 0 ? (
                        <div className="py-5 text-center text-slate-500 border border-dashed border-slate-200 rounded-xl">
                          Sin imágenes adicionales en la galería.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          {secondaryGallery.map((url, idx) => (
                            <div key={`${url}-${idx}`} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                              <div className="aspect-square bg-slate-100 overflow-hidden">
                                <img
                                  src={url}
                                  alt={`Galería ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="p-1.5 flex items-center justify-between gap-1 border-t border-slate-100">
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveGalleryImage(idx, -1)}
                                    className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                    title="Mover a la izquierda"
                                  >
                                    <ArrowLeft size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === secondaryGallery.length - 1}
                                    onClick={() => moveGalleryImage(idx, 1)}
                                    className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                    title="Mover a la derecha"
                                  >
                                    <ArrowRight size={12} />
                                  </button>
                                </div>
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => promoteToMainImage(url)}
                                    className="p-1 rounded text-amber-600 hover:bg-amber-50 cursor-pointer"
                                    title="Establecer como principal"
                                  >
                                    <Star size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => triggerReplaceImage(url)}
                                    className="p-1 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                                    title="Reemplazar imagen"
                                  >
                                    <Upload size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setForm((f) => ({
                                        ...f,
                                        galleryImages: f.galleryImages.filter((g) => g !== url),
                                      }))
                                    }
                                    className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Quitar de galería"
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
                )}

                {/* TAB 4: CATÁLOGO Y ATRIBUTOS */}
                {modalTab === 'catalogo' && (
                  <div className="space-y-5">
                    {/* Categorías */}
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            Categoría principal <span className="text-rose-600 font-bold">*</span>
                          </label>
                          <select
                            aria-required="true"
                            value={form.category}
                            onChange={(e) => {
                              const next = e.target.value;
                              setForm((f) => ({
                                ...f,
                                category: next,
                                categories: appendUniqueTag(f.categories, next),
                              }));
                              clearMissing('category');
                            }}
                            className={`w-full h-9 px-3 border rounded-xl bg-white ${
                              hasMissing('category') ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-300' : 'border-slate-200'
                            }`}
                          >
                            {Array.from(new Set([...categoryOptions, ...form.categories])).map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">Agregar categoría personalizada</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={newCategory}
                              onChange={(e) => setNewCategory(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = newCategory.trim();
                                  if (!clean) return;
                                  setForm((f) => ({
                                    ...f,
                                    category: f.category || clean,
                                    categories: appendUniqueTag(f.categories, clean),
                                  }));
                                  setNewCategory('');
                                }
                              }}
                              placeholder="Ej. Edición Árabe"
                              className="flex-1 h-9 px-3 border border-slate-200 rounded-xl"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = newCategory.trim();
                                if (!clean) return;
                                setForm((f) => ({
                                  ...f,
                                  category: f.category || clean,
                                  categories: appendUniqueTag(f.categories, clean),
                                }));
                                setNewCategory('');
                              }}
                              className="px-3 h-9 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...categoryOptions, ...form.categories])).map((cat) => {
                          const active = form.categories.some((c) => c.toLowerCase() === cat.toLowerCase());
                          const isPrimary = form.category.toLowerCase() === cat.toLowerCase();
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => {
                                if (isPrimary) return;
                                setForm((f) => ({
                                  ...f,
                                  categories: active
                                    ? f.categories.filter((c) => c.toLowerCase() !== cat.toLowerCase())
                                    : appendUniqueTag(f.categories, cat),
                                }));
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                              title={isPrimary ? 'Categoría principal' : 'Activar/quitar categoría'}
                            >
                              {active && <Check size={11} />}
                              <span>{cat}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Colecciones Multi-selección */}
                    <div className="border-t border-slate-100 pt-3 space-y-2.5">
                      <div>
                        <label className="block font-medium text-slate-700">Colecciones del catálogo</label>
                        <p className="text-[11px] text-slate-500">
                          Al guardar se sincroniza automáticamente la membresía en el módulo de Colecciones.
                        </p>
                      </div>
                      {collections.length === 0 ? (
                        <div className="p-3 rounded-xl border border-dashed border-slate-200 text-slate-500">
                          No hay colecciones creadas todavía.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {collections.map((col) => {
                            const selected = form.collectionIds.includes(col.id);
                            return (
                              <button
                                key={col.id}
                                type="button"
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    collectionIds: selected
                                      ? f.collectionIds.filter((id) => id !== col.id)
                                      : [...f.collectionIds, col.id],
                                  }))
                                }
                                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left cursor-pointer ${
                                  selected
                                    ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="font-medium truncate">{col.name}</span>
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                                    selected ? 'bg-emerald-600 text-white' : 'border border-slate-300'
                                  }`}
                                >
                                  {selected && <Check size={11} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {form.customCollections.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-slate-500">Otras etiquetas de colección:</span>
                          {form.customCollections.map((name) => (
                            <span
                              key={name}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                            >
                              {name}
                              <button
                                type="button"
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    customCollections: f.customCollections.filter((x) => x !== name),
                                  }))
                                }
                                className="text-slate-500 hover:text-rose-600 cursor-pointer"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Etiquetas de catálogo */}
                    <div className="border-t border-slate-100 pt-3 space-y-2">
                      <label className="block font-medium text-slate-700">Etiquetas de catálogo</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newTag}
                          onChange={(e) => setNewTag(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setForm((f) => ({ ...f, tags: appendUniqueTag(f.tags, newTag) }));
                              setNewTag('');
                            }
                          }}
                          placeholder="Ej. Best Seller, Regalo, Viral..."
                          className="flex-1 h-9 px-3 border border-slate-200 rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setForm((f) => ({ ...f, tags: appendUniqueTag(f.tags, newTag) }));
                            setNewTag('');
                          }}
                          className="px-3 h-9 border border-slate-200 rounded-xl hover:bg-slate-50 font-medium cursor-pointer"
                        >
                          Agregar
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...suggestions.tags, ...form.tags])).map((tag) => {
                          const active = form.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  tags: active
                                    ? f.tags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
                                    : appendUniqueTag(f.tags, tag),
                                }))
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {active && <Check size={11} />}
                              <span>{tag}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Atributos Personalizados Dinámicos */}
                    {attributes.length > 0 && (
                      <div className="border-t border-slate-100 pt-3 space-y-3">
                        <span className="font-semibold text-slate-900 block">Atributos Personalizados</span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {attributes.map((attr) => (
                            <div key={attr.id}>
                              <label className="block font-medium text-slate-700 mb-1">
                                {attr.name}
                                {attr.required && <span className="text-rose-600 font-bold"> *</span>}
                              </label>
                              <div className={hasMissing(`attr:${attr.key}`) ? 'ring-1 ring-rose-300 rounded-xl' : ''}>
                                {renderDynamicAttrInput(attr)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 5: VISTA PREVIA WEB */}
                {modalTab === 'vista_previa' && (
                  <div className="space-y-4">
                    <div className={`px-3.5 py-2.5 rounded-xl border text-[11px] ${statusMeta.surfaceClass}`}>
                      <strong>Estado en catálogo: {statusMeta.label}.</strong> {statusMeta.helper}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 border border-slate-200 rounded-2xl p-4 bg-slate-50/40">
                      {/* Imagen */}
                      <div className="md:col-span-5 space-y-2.5">
                        <div className="aspect-square rounded-2xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                          {activePreviewImg ? (
                            <img
                              src={activePreviewImg}
                              alt={form.name || 'Vista previa'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="text-center text-slate-400 space-y-1 p-4">
                              <Package size={32} className="mx-auto" />
                              <div className="text-[11px]">Sin imagen configurada</div>
                            </div>
                          )}
                        </div>
                        {previewImages.length > 1 && (
                          <div className="flex flex-wrap gap-2">
                            {previewImages.map((url, idx) => (
                              <button
                                key={`${url}-${idx}`}
                                type="button"
                                onClick={() => setPreviewImgIdx(idx)}
                                className={`w-12 h-12 rounded-xl overflow-hidden border-2 cursor-pointer ${
                                  url === activePreviewImg ? 'border-emerald-600' : 'border-slate-200'
                                }`}
                              >
                                <img
                                  src={url}
                                  alt={`Miniatura ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Detalles públicos */}
                      <div className="md:col-span-7 space-y-3.5">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                            {form.brand || 'SIRO'}
                            {form.concentration ? ` · ${form.concentration}` : ''}
                          </div>
                          <h4 className="text-lg font-bold text-slate-950 mt-0.5">
                            {form.name || 'Nombre del perfume'}
                          </h4>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {form.code || 'SKU automático'}
                            {form.size ? ` · ${form.size}` : ''}
                            {form.gender ? ` · ${form.gender}` : ''}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-3">
                          <span className="text-xl font-bold font-mono text-slate-950">
                            ${Number(form.price || 0).toFixed(2)}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              Number(form.stock || 0) > 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {Number(form.stock || 0) > 0
                              ? `Disponible (${Number(form.stock || 0)} en stock)`
                              : 'Agotado'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed">
                          {form.description.trim() || 'Sin descripción comercial todavía.'}
                        </p>

                        {/* Familia y Pirámide */}
                        <div className="border-t border-slate-200 pt-3 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-900">
                            Familia Olfativa: <span className="font-normal text-slate-700">{form.olfactoryFamily || 'No definida'}</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {[
                              { label: 'Salida', value: form.topNotes },
                              { label: 'Corazón', value: form.heartNotes },
                              { label: 'Fondo', value: form.baseNotes },
                            ].map((row) => (
                              <div key={row.label} className="bg-white border border-slate-200 rounded-xl p-2">
                                <div className="text-[10px] font-semibold uppercase text-slate-500">{row.label}</div>
                                <div className="text-[11px] text-slate-800 mt-0.5">{row.value || '—'}</div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Acordes / Temporada / Ocasión */}
                        {(form.mainAccords.length > 0 || form.recommendedSeason.length > 0 || form.usageOccasion.length > 0) && (
                          <div className="space-y-2 border-t border-slate-200 pt-3">
                            {form.mainAccords.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-semibold uppercase text-slate-500 mr-1">Acordes:</span>
                                {form.mainAccords.map((a) => (
                                  <span key={a} className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-[10px]">
                                    {a}
                                  </span>
                                ))}
                              </div>
                            )}
                            {form.recommendedSeason.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-semibold uppercase text-slate-500 mr-1">Temporada:</span>
                                {form.recommendedSeason.map((s) => (
                                  <span key={s} className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px]">
                                    {s}
                                  </span>
                                ))}
                              </div>
                            )}
                            {form.usageOccasion.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-semibold uppercase text-slate-500 mr-1">Ocasión:</span>
                                {form.usageOccasion.map((o) => (
                                  <span key={o} className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[10px]">
                                    {o}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Organización */}
                        {(form.categories.length > 0 || previewCollectionNames.length > 0 || form.tags.length > 0) && (
                          <div className="border-t border-slate-200 pt-3 space-y-1.5 text-[11px] text-slate-600">
                            {form.categories.length > 0 && (
                              <div><span className="font-semibold text-slate-800">Categorías:</span> {form.categories.join(', ')}</div>
                            )}
                            {previewCollectionNames.length > 0 && (
                              <div><span className="font-semibold text-slate-800">Colecciones:</span> {previewCollectionNames.join(', ')}</div>
                            )}
                            {form.tags.length > 0 && (
                              <div><span className="font-semibold text-slate-800">Etiquetas:</span> {form.tags.join(', ')}</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
                <div className="text-[11px] text-slate-500">
                  {editing ? `Editando ${editing.code}` : 'Nuevo producto SIRO'} · Web: <span className={`font-semibold ${statusMeta.textClass}`}>{statusMeta.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-xs border border-slate-200 bg-white rounded-xl cursor-pointer hover:bg-slate-50"
                  >
                    {canEdit || canPublish || canCreate ? 'Cancelar' : 'Cerrar'}
                  </button>
                  {(canEdit || canPublish || (!editing && canCreate)) && (
                    <button
                      type="submit"
                      disabled={saving || uploadingImg}
                      aria-busy={saving}
                      className={`px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                        saving ? 'pointer-events-none' : ''
                      }`}
                    >
                      {saving ? 'Guardando...' : uploadingImg ? 'Subiendo imagen...' : 'Guardar Perfume'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Quick Price / Stock Modal */}
      {quickTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveQuick}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-950">Actualización rápida · {quickTarget.name}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Precio de compra</label>
                <input
                  type="number"
                  step="0.01"
                  disabled={!canCostos}
                  value={quickCost}
                  onChange={(e) => setQuickCost(e.target.value)}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Precio de venta</label>
                <input
                  type="number"
                  step="0.01"
                  value={quickPrice}
                  onChange={(e) => setQuickPrice(e.target.value)}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Existencias disponibles</label>
                <input
                  type="number"
                  min={0}
                  value={quickStock}
                  onChange={(e) => setQuickStock(e.target.value)}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                Movimientos · {historyProduct.name}
              </h3>
              <button type="button" onClick={() => setHistoryProduct(null)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>
            {loadingHistory ? (
              <div className="py-6 text-center text-xs text-slate-500">Cargando historial...</div>
            ) : historyMovements.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">Sin movimientos registrados aún.</div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                {historyMovements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {m.type.toUpperCase()} ({m.quantity}) · {m.concept}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {m.date?.slice(0, 16).replace('T', ' ')} · {m.user}
                      </div>
                    </div>
                    <div className="font-mono text-right text-slate-700 shrink-0">
                      {m.previousStock} → {m.newStock}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-950">Eliminar "{deleteTarget.name}"</h3>
              <button
                type="button"
                onClick={() => void inspectDeleteFkDiagnostics(deleteTarget)}
                disabled={loadingFkDiag}
                className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer shrink-0 disabled:opacity-50"
              >
                {loadingFkDiag ? 'Analizando...' : 'Analizar movimientos'}
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Si prefieres conservar el historial de ventas sin eliminarlo, usa la opción "Archivar".
            </p>
            {deleteError && (
              <div className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800 font-medium">
                {deleteError}
              </div>
            )}
            {deleteFkDiag && (
              <div className="px-3 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-[11px] text-amber-950 space-y-2">
                <div className="font-semibold">
                  Diagnóstico de llave foránea
                  {deleteFkDiag.constraint ? ` (${deleteFkDiag.constraint})` : ''}
                </div>
                {deleteFkDiag.blockingMovements.length > 0 ? (
                  <div className="space-y-1">
                    <div>
                      Movimientos de inventario vinculados ({deleteFkDiag.totalBlockingMovements}):
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-amber-200/70 bg-white rounded-lg border border-amber-200/80">
                      {deleteFkDiag.blockingMovements.map((m) => (
                        <div key={`${m.id}-${m.date}`} className="px-2.5 py-1.5">
                          <div className="font-medium text-slate-900">
                            {m.type.toUpperCase()} ({m.quantity}) · {m.concept || m.reference || 'Sin concepto'}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">
                            ID: {m.id} · {m.date ? m.date.slice(0, 10) : '—'}
                            {m.bodega ? ` · ${m.bodega}` : ''}
                            {m.linkedByFk ? ' · Enlazado por FK' : ' · Coincide por código'}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>No hay movimientos de inventario bloqueando este producto.</div>
                )}
                {deleteFkDiag.blockingOtherCounts &&
                  (deleteFkDiag.blockingOtherCounts.ajustes > 0 ||
                    deleteFkDiag.blockingOtherCounts.ventas > 0 ||
                    deleteFkDiag.blockingOtherCounts.compras > 0) && (
                    <div className="text-[10px]">
                      Otras referencias: {deleteFkDiag.blockingOtherCounts.ajustes} ajuste(s),{' '}
                      {deleteFkDiag.blockingOtherCounts.ventas} línea(s) de venta,{' '}
                      {deleteFkDiag.blockingOtherCounts.compras} línea(s) de compra.
                    </div>
                  )}
                {Array.isArray(deleteFkDiag.resolutionGuide) && deleteFkDiag.resolutionGuide.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                    {deleteFkDiag.resolutionGuide.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                  setDeleteFkDiag(null);
                }}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-xl cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Eliminando...' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
