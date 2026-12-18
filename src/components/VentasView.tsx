import React, { useState } from 'react';
import { ShoppingBag, History, FileText, FileSpreadsheet } from 'lucide-react';
import { Product, Client, Invoice, CreditDebitNote } from '../types';
import POSSalesView from './POSSalesView';
import InvoicesHistoryView from './InvoicesHistoryView';
import CreditDebitNotesView from './CreditDebitNotesView';
import ProformasHistoryView from './ProformasHistoryView';
import PinLockScreen from './PinLockScreen';
import { useUserPermissions } from '../hooks/useUserPermissions';


interface VentasViewProps {
  products: Product[];
  clients: Client[];
  invoices: Invoice[];
  categories: string[];
  onAddInvoice: (invoice: Invoice) => Promise<void> | void;
  onRefundInvoice: (invoiceId: string) => Promise<void> | void;
  onUpdateInvoice?: (invoice: Invoice) => Promise<void> | void;
  onAddClient: (client: Client) => void;
  onUpdateProductStock: (productId: string, newStock: number) => void;
  temporarySales: any[];
  setTemporarySales: React.Dispatch<React.SetStateAction<any[]>>;
  restoreSaleRequest: any | null;
  onClearRestoreSaleRequest: () => void;
  onRestoreSaleToPOS?: (restoreData: any) => void;
  creditDebitNotes?: CreditDebitNote[];
  onAddCreditDebitNote?: (note: CreditDebitNote) => Promise<void> | void;
  onUpdateCreditDebitNote?: (note: CreditDebitNote) => void;
  initialSubTab?: 'pos' | 'historial' | 'proformas' | 'notas';
}

export default function VentasView({
  products,
  clients,
  invoices,
  categories,
  onAddInvoice,
  onRefundInvoice,
  onUpdateInvoice,
  onAddClient,
  onUpdateProductStock,
  temporarySales,
  setTemporarySales,
  restoreSaleRequest,
  onClearRestoreSaleRequest,
  onRestoreSaleToPOS,
  creditDebitNotes = [],
  onAddCreditDebitNote = () => {},
  onUpdateCreditDebitNote = () => {},
  initialSubTab = 'pos'
}: VentasViewProps) {
  const { can } = useUserPermissions();
  const canNotas = can('ventas.notas');
  const [activeSubTab, setActiveSubTab] = useState<'pos' | 'historial' | 'proformas' | 'notas'>(() =>
    initialSubTab === 'notas' && !can('ventas.notas') ? 'pos' : initialSubTab
  );

  React.useEffect(() => {
    if (activeSubTab === 'notas' && !canNotas) {
      setActiveSubTab('pos');
    }
  }, [activeSubTab, canNotas]);

  // General Sales Module Security Lock State (protects ALL submodules)
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => {
    return sessionStorage.getItem('pos_is_unlocked') === 'true';
  });

  const handleLockSalesModule = () => {
    setIsUnlocked(false);
    sessionStorage.removeItem('pos_is_unlocked');
  };

  // IF MODULE IS LOCKED, SHOW SLEEK, SUBTLE ACCESS CONTROL SCREEN
  if (!isUnlocked) {
    return (
      <PinLockScreen
        title="Estación de Ventas"
        subtitle="Terminal protegida · Ingrese su PIN personal para acceder a la facturación"
        moduleName="Módulo de Ventas"
        onUnlockSuccess={() => setIsUnlocked(true)}
      />
    );
  }

  return (
    <div className="flex-1 flex flex-col w-full max-w-full min-w-0 min-h-0 space-y-2.5 sm:space-y-3">
      {/* Module Navigation Subtabs Header */}
      <div className="bg-slate-200/85 border border-slate-300/90 px-2 sm:px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 select-none rounded-xl shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* TAB 1: PUNTO DE VENTA / POS */}
          <button
            type="button"
            onClick={() => setActiveSubTab('pos')}
            className={`py-1.5 sm:py-2 px-3 sm:px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 sm:gap-2 border transition cursor-pointer whitespace-nowrap ${
              activeSubTab === 'pos'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <ShoppingBag size={14} className={activeSubTab === 'pos' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Punto de Venta (POS)</span>
          </button>

          {/* TAB 2: HISTORIAL DE VENTAS */}
          <button
            type="button"
            onClick={() => setActiveSubTab('historial')}
            className={`py-1.5 sm:py-2 px-3 sm:px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 sm:gap-2 border transition cursor-pointer whitespace-nowrap ${
              activeSubTab === 'historial'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <History size={14} className={activeSubTab === 'historial' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Historial de Ventas</span>
          </button>

          {/* TAB 3: HISTORIAL EXCLUSIVO DE PROFORMAS */}
          <button
            type="button"
            onClick={() => setActiveSubTab('proformas')}
            className={`py-1.5 sm:py-2 px-3 sm:px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 sm:gap-2 border transition cursor-pointer whitespace-nowrap ${
              activeSubTab === 'proformas'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <FileSpreadsheet size={14} className={activeSubTab === 'proformas' ? 'text-indigo-600' : 'text-slate-400'} />
            <span>Proformas</span>
          </button>

          {/* TAB 4: NOTAS DE CRÉDITO Y DÉBITO */}
          {canNotas && (
            <button
              type="button"
              onClick={() => setActiveSubTab('notas')}
              className={`py-1.5 sm:py-2 px-3 sm:px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 sm:gap-2 border transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'notas'
                  ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                  : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
              }`}
            >
              <FileText size={14} className={activeSubTab === 'notas' ? 'text-purple-600' : 'text-slate-400'} />
              <span>Notas Créd./Déb.</span>
            </button>
          )}
        </div>

      </div>

      {/* SUBTAB CONTENT */}
      <div className="flex-1 flex flex-col w-full max-w-full min-w-0 min-h-0">
        {activeSubTab === 'pos' && (
          <POSSalesView
            products={products}
            clients={clients}
            categories={categories}
            invoicesCount={invoices.length}
            onAddInvoice={onAddInvoice}
            onAddClient={onAddClient}
            onUpdateProductStock={onUpdateProductStock}
            temporarySales={temporarySales}
            setTemporarySales={setTemporarySales}
            restoreSaleRequest={restoreSaleRequest}
            onClearRestoreSaleRequest={onClearRestoreSaleRequest}
            isUnlocked={isUnlocked}
            setIsUnlocked={setIsUnlocked}
            onLockSalesModule={handleLockSalesModule}
          />
        )}

        {activeSubTab === 'historial' && (
          <InvoicesHistoryView
            invoices={invoices}
            products={products}
            creditDebitNotes={creditDebitNotes}
            onRefundInvoice={onRefundInvoice}
            onUpdateInvoice={onUpdateInvoice}
            onUpdateProductStock={onUpdateProductStock}
            onExtractInvoiceData={(restoreData) => {
              if (onRestoreSaleToPOS) {
                onRestoreSaleToPOS(restoreData);
              }
              setActiveSubTab('pos');
            }}
          />
        )}

        {activeSubTab === 'proformas' && (
          <ProformasHistoryView
            invoices={invoices}
            products={products}
            onUpdateInvoice={onUpdateInvoice}
            onConvertToInvoice={(restoreData) => {
              if (onRestoreSaleToPOS) {
                onRestoreSaleToPOS(restoreData);
              }
              setActiveSubTab('pos');
            }}
            onGoToPOSForNewProforma={() => {
              setActiveSubTab('pos');
            }}
          />
        )}

        {activeSubTab === 'notas' && canNotas && (
          <CreditDebitNotesView
            invoices={invoices}
            products={products}
            notes={creditDebitNotes}
            onAddNote={onAddCreditDebitNote}
            onUpdateNote={onUpdateCreditDebitNote}
            onUpdateInvoice={onUpdateInvoice || (() => {})}
            onUpdateProductStock={onUpdateProductStock}
          />
        )}
      </div>
    </div>
  );
}

