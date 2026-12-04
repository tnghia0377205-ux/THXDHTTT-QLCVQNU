import React, { useEffect, useState } from 'react';
import {
  LayoutGrid,
  FileInput,
  FileOutput,
  ClipboardList,
  Archive,
  Building2,
  Users,
  ShieldCheck,
  Settings,
  Search,
  Bell,
  ChevronDown,
  LogOut,
  KeyRound,
  Sparkles,
  Menu,
  X,
  CheckCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, getAccessToken } from '../api/client';
import { RoleBadge } from './StatusBadge';

const SEARCH_PLACEHOLDERS = {
  incoming: 'Tìm số hiệu, trích yếu, cơ quan, tệp...',
  outgoing: 'Tìm số hiệu, trích yếu, cơ quan, tệp...',
  tasks: 'Tìm công việc, công văn, người xử lý...',
  archive: 'Tìm hồ sơ lưu trữ, số hiệu, mã hộp...',
  departments: 'Tìm mã đơn vị, tên đơn vị, trưởng đơn vị...',
  users: 'Tìm mã cán bộ, họ tên, email, số điện thoại...',
  audit: 'Tìm tài khoản, địa chỉ IP, nội dung thao tác...',
  dashboard: 'Tìm kiếm công văn, số hiệu...',
  'admin-system': 'Tìm kiếm công văn, số hiệu...',
};

export default function Layout({
  activeTab,
  onTabChange,
  globalSearch,
  onGlobalSearchChange,
  onGlobalSearchSubmit,
  onOpenSecurity,
  onOpenAiAssistant,
  children,
}) {
  const { user, logout } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotif, setShowNotif] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [searchInput, setSearchInput] = useState(globalSearch || '');

  useEffect(() => {
    setSearchInput(globalSearch || '');
  }, [globalSearch]);

  useEffect(() => {
    if (activeTab === 'dashboard' || activeTab === 'admin-system') return;
    const t = setTimeout(() => {
      if (searchInput !== globalSearch) {
        onGlobalSearchChange(searchInput);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [searchInput, activeTab]);

  async function loadNotifications() {
    try {
      const res = await apiFetch('/notifications');
      setNotifications(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
    } catch {}
  }

  useEffect(() => {
    loadNotifications();
    const token = getAccessToken();
    let es = null;
    if (token && typeof EventSource !== 'undefined') {
      es = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(token)}`);
      es.addEventListener('notification', (ev) => {
        try {
          const item = JSON.parse(ev.data);
          setNotifications((prev) => [item, ...prev].slice(0, 40));
          setUnreadCount((c) => c + 1);
        } catch {}
      });
    }
    const timer = setInterval(loadNotifications, 60000);
    return () => {
      if (es) es.close();
      clearInterval(timer);
    };
  }, []);

  const navItems = [
    { id: 'dashboard', label: 'Tổng quan', icon: LayoutGrid, roles: ['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN'] },
    { id: 'incoming', label: 'Văn bản đến', icon: FileInput, roles: ['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN'] },
    { id: 'outgoing', label: 'Văn bản đi', icon: FileOutput, roles: ['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN'] },
    { id: 'tasks', label: 'Công việc xử lý', icon: ClipboardList, roles: ['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN'] },
    { id: 'archive', label: 'Hồ sơ lưu trữ', icon: Archive, roles: ['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN'] },
    { id: 'departments', label: 'Quản lý đơn vị', icon: Building2, roles: ['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN'] },
    { id: 'users', label: 'Quản lý người dùng', icon: Users, roles: ['ADMIN'] },
    { id: 'admin-system', label: 'Quản trị hệ thống', icon: Settings, roles: ['ADMIN'] },
    // CHỈ ADMIN MỚI ĐƯỢC XEM NHẬT KÝ THAO TÁC
    { id: 'audit', label: 'Nhật ký thao tác', icon: ShieldCheck, roles: ['ADMIN'] },
  ].filter((item) => item.roles.includes(user?.roleCode));

  async function markRead(id) {
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
      loadNotifications();
    } catch {}
  }

  async function markAllRead() {
    try {
      await apiFetch('/notifications/read-all', { method: 'POST' });
      loadNotifications();
    } catch {}
  }

  function handleSearchForm(e) {
    e.preventDefault();
    onGlobalSearchSubmit(searchInput);
  }

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-300 w-64 select-none">
      {/* Brand header with QNU circular logo */}
      <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-800/80">
        <img
          src="/images/qnu-logo.jpg"
          alt="Logo QNU"
          className="w-9 h-9 rounded-full object-cover border border-slate-700 bg-white shrink-0"
        />
        <div className="min-w-0">
          <div className="text-[15px] font-bold text-white tracking-tight truncate">Công văn số QNU</div>
          <div className="text-[11px] text-slate-400 truncate">Quản lý công văn · ĐH Quy Nhơn</div>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-5">
        <div className="px-3 mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          QUẢN LÝ HỆ THỐNG
        </div>
        <nav className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onTabChange(item.id);
                  setMobileMenu(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors ${
                  active
                    ? 'bg-slate-800/90 text-white shadow-sm ring-1 ring-slate-700/70'
                    : 'text-slate-300 hover:bg-slate-800/50 hover:text-white'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-slate-800/80 bg-slate-900/50">
        <div className="text-xs text-slate-400 truncate">{user?.departmentName || 'Trường Đại học Quy Nhơn'}</div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-200 truncate">{user?.fullName}</span>
          <RoleBadge role={user?.roleCode} />
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC]">
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{SidebarContent}</aside>

      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/60" onClick={() => setMobileMenu(false)} />
          <div className="relative z-10 h-full">{SidebarContent}</div>
          <button
            onClick={() => setMobileMenu(false)}
            className="relative z-10 m-3 p-2 h-10 w-10 rounded-lg bg-slate-800 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200/90 px-4 lg:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenu(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Mở menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 hidden sm:block">
              <div className="text-[15px] font-semibold text-slate-900 truncate">Hệ thống quản lý văn bản</div>
              <div className="text-xs text-slate-500 truncate">Trường Đại học Quy Nhơn</div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-1 sm:flex-initial justify-end">
            <form onSubmit={handleSearchForm} className="flex items-center relative flex-1 sm:flex-initial max-w-xs sm:max-w-none">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={SEARCH_PLACEHOLDERS[activeTab] || 'Tìm kiếm...'}
                className="w-full sm:w-60 md:w-72 lg:w-80 pl-9 pr-8 py-1.5 text-sm bg-slate-100/80 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 transition-colors"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    onGlobalSearchChange('');
                  }}
                  title="Xóa tìm kiếm"
                  className="absolute right-2.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            <button
              onClick={onOpenAiAssistant}
              title="Trợ lý tra cứu AI nội bộ"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trợ lý QNU</span>
            </button>

            <div className="relative">
              <button
                onClick={() => {
                  setShowNotif((v) => !v);
                  setShowProfile(false);
                }}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
                aria-label="Thông báo"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotif && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-xl border border-slate-200 shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">Thông báo ({unreadCount} chưa đọc)</span>
                    <button
                      onClick={markAllRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      <CheckCheck className="w-3.5 h-3.5" /> Đọc tất cả
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-sm text-slate-500">Không có thông báo mới.</div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.NotificationId}
                          onClick={() => !n.IsRead && markRead(n.NotificationId)}
                          className={`p-3.5 cursor-pointer hover:bg-slate-50 transition-colors ${!n.IsRead ? 'bg-blue-50/40' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-900">{n.Title}</div>
                            {!n.IsRead && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 mt-1" />}
                          </div>
                          <div className="text-xs text-slate-600 mt-1">{n.Message}</div>
                          <div className="text-[11px] text-slate-400 mt-1">
                            {new Date(n.CreatedAt).toLocaleString('vi-VN')}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                onClick={() => {
                  setShowProfile((v) => !v);
                  setShowNotif(false);
                }}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700">
                  {user?.username?.slice(0, 1).toUpperCase()}
                </div>
                <span className="text-sm font-medium text-slate-800 hidden sm:inline">{user?.username}</span>
                <ChevronDown className="w-4 h-4 text-slate-400" />
              </button>

              {showProfile && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl border border-slate-200 shadow-xl z-40 py-2">
                  <div className="px-4 py-2.5 border-b border-slate-100">
                    <div className="text-sm font-semibold text-slate-900">{user?.fullName}</div>
                    <div className="text-xs text-slate-500">
                      {user?.staffCode} · {user?.email}
                    </div>
                    <div className="mt-1.5">
                      <RoleBadge role={user?.roleCode} />
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setShowProfile(false);
                      onOpenSecurity();
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2.5"
                  >
                    <KeyRound className="w-4 h-4 text-slate-500" />
                    Bảo mật & Phiên đăng nhập
                  </button>
                  <button
                    onClick={logout}
                    className="w-full px-4 py-2 text-left text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-2.5"
                  >
                    <LogOut className="w-4 h-4" />
                    Đăng xuất
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-7 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
