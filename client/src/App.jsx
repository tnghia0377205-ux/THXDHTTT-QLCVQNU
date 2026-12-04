import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import SecurityModal from './components/SecurityModal';
import AiAssistantModal from './components/AiAssistantModal';
import DocumentDetailModal from './components/DocumentDetailModal';
import DocumentFormModal from './components/DocumentFormModal';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import DocumentsPage from './pages/DocumentsPage';
import TasksPage from './pages/TasksPage';
import ArchivePage from './pages/ArchivePage';
import DepartmentsPage from './pages/DepartmentsPage';
import UsersPage from './pages/UsersPage';
import AuditLogsPage from './pages/AuditLogsPage';
import AdminSystemPage from './pages/AdminSystemPage';
import { apiFetch } from './api/client';

function AppShell() {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [editingDoc, setEditingDoc] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Đang khởi tạo hệ thống Công văn số QNU...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab);
    setGlobalSearch('');
  }

  function handleGlobalSearchSubmit(q) {
    setGlobalSearch(q);
    if (activeTab === 'dashboard' || activeTab === 'admin-system') {
      setActiveTab('incoming');
    }
  }

  async function handleOpenEdit(doc) {
    try {
      const res = await apiFetch('/departments');
      setDepartments(res.departments || []);
    } catch {}
    setEditingDoc(doc);
  }

  const adminTabs = new Set(['audit', 'users', 'admin-system']);
  const safeTab = adminTabs.has(activeTab) && user.roleCode !== 'ADMIN' ? 'dashboard' : activeTab;

  return (
    <>
      <Layout
        activeTab={safeTab}
        onTabChange={handleTabChange}
        globalSearch={globalSearch}
        onGlobalSearchChange={setGlobalSearch}
        onGlobalSearchSubmit={handleGlobalSearchSubmit}
        onOpenSecurity={() => setSecurityOpen(true)}
        onOpenAiAssistant={() => setAiOpen(true)}
      >
        {safeTab === 'dashboard' && (
          <DashboardPage
            key={`dash-${refreshTick}`}
            onOpenDoc={(id) => setSelectedDocId(id)}
            onNavigate={(tab) => handleTabChange(tab)}
          />
        )}
        {safeTab === 'incoming' && (
          <DocumentsPage
            key={`in-${refreshTick}`}
            direction="INCOMING"
            searchQuery={globalSearch}
            onClearSearch={() => setGlobalSearch('')}
            onOpenDoc={(id) => setSelectedDocId(id)}
          />
        )}
        {safeTab === 'outgoing' && (
          <DocumentsPage
            key={`out-${refreshTick}`}
            direction="OUTGOING"
            searchQuery={globalSearch}
            onClearSearch={() => setGlobalSearch('')}
            onOpenDoc={(id) => setSelectedDocId(id)}
          />
        )}
        {safeTab === 'tasks' && (
          <TasksPage key={`tasks-${refreshTick}`} searchQuery={globalSearch} onOpenDoc={(id) => setSelectedDocId(id)} />
        )}
        {safeTab === 'archive' && (
          <ArchivePage
            key={`arch-${refreshTick}`}
            searchQuery={globalSearch}
            onClearSearch={() => setGlobalSearch('')}
            onOpenDoc={(id) => setSelectedDocId(id)}
          />
        )}
        {safeTab === 'departments' && <DepartmentsPage key={`dept-${refreshTick}`} searchQuery={globalSearch} />}
        {safeTab === 'users' && <UsersPage key={`users-${refreshTick}`} searchQuery={globalSearch} />}
        {safeTab === 'admin-system' && <AdminSystemPage key={`sys-${refreshTick}`} />}
        {safeTab === 'audit' && <AuditLogsPage key={`audit-${refreshTick}`} searchQuery={globalSearch} />}
      </Layout>

      <DocumentDetailModal
        docId={selectedDocId}
        onClose={() => setSelectedDocId(null)}
        onUpdated={() => setRefreshTick((t) => t + 1)}
        onEdit={handleOpenEdit}
      />

      <DocumentFormModal
        open={Boolean(editingDoc)}
        direction={editingDoc?.Direction}
        initialDoc={editingDoc}
        departments={departments}
        onClose={() => setEditingDoc(null)}
        onSaved={() => setRefreshTick((t) => t + 1)}
      />

      <SecurityModal
        open={securityOpen || user.mustChangePassword}
        forcePasswordChange={user.mustChangePassword}
        onClose={() => setSecurityOpen(false)}
      />

      <AiAssistantModal open={aiOpen} onClose={() => setAiOpen(false)} onSelectDoc={(id) => setSelectedDocId(id)} />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
