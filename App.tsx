
import React, { useState, Suspense } from 'react';
import { AppProvider, useApp, isExecutiveRole, findUnclosedPreviousShift } from './store';
import { Layout } from './components/Layout';
import { Dashboard } from './components/Dashboard';
import { POS } from './components/POS';
import { Inventory } from './components/Inventory';
import { ProductionManagement } from './components/ProductionManagement';
import { MenuManagement } from './components/MenuManagement';
import { StaffManagement } from './components/StaffManagement';
import { Reports } from './components/Reports';
import { Login } from './components/Login';
import { ExpenseManagement } from './components/ExpenseManagement';
import { ClosingManagement } from './components/ClosingManagement';
import { CategoryManagement } from './components/CategoryManagement';
import { PurchaseManagement } from './components/PurchaseManagement';
import { OutletManagement } from './components/OutletManagement';
import { StockTransferManagement } from './components/StockTransferManagement';
import { PrinterSettings } from './components/PrinterSettings';
import { CRM } from './components/CRM';
import { LoyaltyManagement } from './components/LoyaltyManagement';
import { Attendance } from './components/Attendance';
import { MenuEngineering } from './components/MenuEngineering';
import { Maintenance } from './components/Maintenance';
import { UnclosedShiftModal } from './components/UnclosedShiftModal';

const MainApp: React.FC = () => {
  const { isAuthenticated, isInitialLoading, brandConfig, currentUser, attendance } = useApp();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [approvalToast, setApprovalToast] = useState<string | null>(null);

  if (isInitialLoading) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#0f172a] text-white">
        <div className="w-16 h-16 border-4 border-t-transparent rounded-full animate-spin mb-6" style={{ borderColor: brandConfig.primaryColor || '#f97316', borderTopColor: 'transparent' }}></div>
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Initializing {brandConfig.name || 'System'} Cloud...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  const unclosedPreviousShift =
    currentUser && !isExecutiveRole(currentUser.role)
      ? findUnclosedPreviousShift(currentUser.id, attendance || [])
      : undefined;

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard': return <Dashboard setActiveTab={setActiveTab} />;
      case 'pos': return <POS setActiveTab={setActiveTab} />;
      case 'attendance': return <Attendance setActiveTab={setActiveTab} />;
      case 'crm': return <CRM />;
      case 'loyalty': return <LoyaltyManagement />;
      case 'printer': return <PrinterSettings />;
      case 'inventory': return <Inventory />;
      case 'production': return <ProductionManagement setActiveTab={setActiveTab} />;
      case 'transfers': return <StockTransferManagement />;
      case 'purchases': return <PurchaseManagement />;
      case 'menu': return <MenuManagement />;
      case 'categories': return <CategoryManagement />;
      case 'expenses': return <ExpenseManagement />;
      case 'closing': return (
        <ClosingManagement
          setActiveTab={setActiveTab}
          onShiftClosed={(msg) => {
            setApprovalToast(msg);
            setTimeout(() => setApprovalToast(null), 5000);
          }}
        />
      );
      case 'reports': return <Reports />;
      case 'staff': return <StaffManagement />;
      case 'outlets': return <OutletManagement />;
      case 'engineering': return <MenuEngineering />;
      case 'maintenance': return <Maintenance />;
      default: return <Dashboard setActiveTab={setActiveTab} />;
    }
  };

  return (
    <Layout activeTab={activeTab} setActiveTab={setActiveTab}>
      <div className="h-full relative">
        {approvalToast && (
          <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[950] w-full max-w-md px-4 animate-in slide-in-from-top-5">
            <div className="bg-emerald-600 text-white px-6 py-4 rounded-3xl shadow-2xl border-2 border-emerald-400 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xl">✅</span>
                <p className="text-[11px] font-black uppercase leading-snug">{approvalToast}</p>
              </div>
              <button onClick={() => setApprovalToast(null)} className="text-xs font-black opacity-75 hover:opacity-100">✕</button>
            </div>
          </div>
        )}
        <Suspense fallback={<div className="p-10 text-center animate-pulse">Memuat...</div>}>
          {renderContent()}
        </Suspense>
        {unclosedPreviousShift && (
          <UnclosedShiftModal
            hangingShift={unclosedPreviousShift}
            onApproved={(msg) => {
              setApprovalToast(msg);
              setActiveTab('attendance');
              setTimeout(() => setApprovalToast(null), 5000);
            }}
          />
        )}
      </div>
    </Layout>
  );
};

const App: React.FC = () => {
  return (
    <AppProvider>
      <MainApp />
    </AppProvider>
  );
};

export default App;
