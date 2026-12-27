import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Zap,
  Clock,
  Search,
  Filter,
  Users,
  AlertTriangle,
  Send,
  Play,
  Key,
  Tag,
  Percent,
  Plus,
  Trash2,
  Radio,
  FileText,
  DollarSign,
  HelpCircle,
  Lock,
  Unlock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Coupon, Course, User, WalletOrder } from '../types';
import { getClientAuthHeaders } from '../utils/authToken';
import { formatStudentDisplayName } from '../utils/nameUtils';
import { ConfirmDialog } from './ConfirmDialog';

interface WalletGatewayAdminTabProps {
  courses: Course[];
  students: User[];
  initialSubTab?: 'orders' | 'simulator' | 'config' | 'coupons' | 'logs';
}

interface GatewayConfig {
  receivingWalletNumber: string;
  receivingWalletName: string;
  webhookUrl: string;
  webhookSecret?: string;
  taskerPayloadTemplate?: string;
}

export const WalletGatewayAdminTab: React.FC<WalletGatewayAdminTabProps> = ({
  courses,
  students,
  initialSubTab = 'orders',
}) => {
  // Navigation sub-tabs — البوابة مبسطة: طلبات التحويل + أكواد الخصم بس
  const [activeSubTab, setActiveSubTab] = useState<'orders' | 'simulator' | 'config' | 'coupons' | 'logs'>(
    initialSubTab === 'coupons' ? 'coupons' : 'orders'
  );
  useEffect(() => {
    setActiveSubTab(initialSubTab === 'coupons' ? 'coupons' : 'orders');
  }, [initialSubTab]);

  // Orders State
  const [orders, setOrders] = useState<WalletOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<'all' | 'Pending' | 'Completed' | 'Rejected'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Unmatched SMS Buffer & Logs
  const [unmatchedSms, setUnmatchedSms] = useState<any[]>([]);
  const [unmatchedCount, setUnmatchedCount] = useState<number>(0);

  const defaultWebhookUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/api/gateway/sms-webhook`
    : '/api/gateway/sms-webhook';

  // Gateway Config State
  const [config, setConfig] = useState<GatewayConfig>({
    receivingWalletNumber: '01030102744',
    receivingWalletName: 'فودافون كاش - منصة المتفلسفة التعليمية',
    webhookUrl: defaultWebhookUrl,
    webhookSecret: '',
  });
  const [walletInput, setWalletInput] = useState('01030102744');
  const [secretInput, setSecretInput] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  // Clipboard
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [pendingDeleteCoupon, setPendingDeleteCoupon] = useState<string | null>(null);

  // SMS Simulator State
  const [simSender, setSimSender] = useState('');
  const [simMessage, setSimMessage] = useState('');
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<any>(null);

  // Coupons State
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loadingCoupons, setLoadingCoupons] = useState(false);
  const [showAddCoupon, setShowAddCoupon] = useState(false);
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newDiscountType, setNewDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [newDiscountValue, setNewDiscountValue] = useState<number | ''>('');
  const [newMaxUses, setNewMaxUses] = useState('');
  const [newCouponNote, setNewCouponNote] = useState('');

  // Load orders & config
  const fetchGatewayData = async () => {
    setLoadingOrders(true);
    setLoadError(null);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/gateway/orders', {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders || []);
        setUnmatchedSms(data.unmatchedSms || []);
        setUnmatchedCount(data.unmatchedSmsCount || 0);
        if (data.config) {
          setConfig((prev) => ({
            ...prev,
            ...data.config,
          }));
          setWalletInput(data.config.receivingWalletNumber || '01030102744');
        }
      } else {
        const errData = await res.json().catch(() => null);
        setLoadError(errData?.error || 'تعذر تحميل طلبات الدفع من السيرفر.');
      }
    } catch (err: any) {
      console.warn('Failed to fetch gateway orders:', err);
      setLoadError('انتهت مهلة الاتصال بالخادم أو تعذر جلب طلبات فودافون كاش.');
    } finally {
      setLoadingOrders(false);
    }
  };

  // Load coupons
  const fetchCoupons = async () => {
    setLoadingCoupons(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/coupons', {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = await res.json();
        setCoupons(data.coupons || []);
      }
    } catch (err) {
      console.warn('Failed to load coupons:', err);
    } finally {
      setLoadingCoupons(false);
    }
  };

  useEffect(() => {
    fetchGatewayData();
    fetchCoupons();
    const interval = setInterval(fetchGatewayData, 12000);
    return () => clearInterval(interval);
  }, []);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  // Save config
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/gateway/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          receivingWalletNumber: walletInput.trim(),
          ...(secretInput.trim() ? { webhookSecret: secretInput.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast({ text: 'تم حفظ وتحديث إعدادات البوابة بنجاح! 🚀', type: 'success' });
        setConfig((prev) => ({
          ...prev,
          receivingWalletNumber: walletInput.trim(),
          webhookSecret: secretInput.trim(),
        }));
      } else {
        throw new Error(data.error || 'فشل حفظ الإعدادات');
      }
    } catch (err: any) {
      setToast({ text: err.message || 'حدث خطأ أثناء حفظ الإعدادات', type: 'error' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Receipt Preview Modal State
  const [previewReceiptOrder, setPreviewReceiptOrder] = useState<WalletOrder | null>(null);

  // Admin manually approve order (1-click instant activation)
  const handleApproveOrder = async (orderId: string) => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/gateway/orders/${orderId}/approve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reviewedBy: 'الإدارة' }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast({ text: 'تم اعتماد الإيصال وتفعيل الكورس للطالب فوراً! 🎉', type: 'success' });
        setPreviewReceiptOrder(null);
        fetchGatewayData();
      } else {
        throw new Error(data.error || 'فشل اعتماد الطلب');
      }
    } catch (err: any) {
      setToast({ text: err.message || 'حدث خطأ أثناء الاعتماد', type: 'error' });
    }
  };

  // Admin manually reject order (1-click rejection)
  const handleRejectOrder = async (orderId: string) => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/gateway/orders/${orderId}/reject`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: 'لم يتم التحقق من صحة إيصال التحويل المرفق' }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast({ text: 'تم رفض الطلب وإشعار الطالب.', type: 'success' });
        setPreviewReceiptOrder(null);
        fetchGatewayData();
      } else {
        throw new Error(data.error || 'فشل رفض الطلب');
      }
    } catch (err: any) {
      setToast({ text: err.message || 'حدث خطأ أثناء الرفض', type: 'error' });
    }
  };

  // Run SMS Simulator
  const handleRunSimulator = async () => {
    if (!simMessage.trim()) return;
    setSimRunning(true);
    setSimResult(null);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/gateway/simulate-sms', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sender: simSender,
          message: simMessage,
        }),
      });
      const data = await res.json();
      setSimResult(data);
      if (data?.result?.activated) {
        setToast({
          text: `🎉 تمت محاكاة الرسالة وتفعيل كورس "${data.result.courseTitle}" للطالب بنجاح!`,
          type: 'success',
        });
        fetchGatewayData();
      } else if (data?.result?.buffered) {
        setToast({
          text: 'تم حفظ الرسالة في الانتظار (Buffer) لمطابقتها فور تسجيل الطالب للطلب.',
          type: 'success',
        });
        fetchGatewayData();
      } else if (!data?.result?.success) {
        setToast({
          text: data?.result?.error || 'فشلت معالجة نص الرسالة في المحاكاة.',
          type: 'error',
        });
      }
    } catch (err: any) {
      setToast({ text: err.message || 'فشلت تجربة المحاكي', type: 'error' });
    } finally {
      setSimRunning(false);
    }
  };

  // Create Coupon
  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCouponCode.trim()) return;
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/coupons', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          code: newCouponCode.trim().toUpperCase(),
          discountType: newDiscountType,
          discountValue: Number(newDiscountValue) || 10,
          maxUses: Number(newMaxUses) || 100,
          note: newCouponNote.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast({ text: `تم إنشاء كود الخصم (${newCouponCode.toUpperCase()}) بنجاح!`, type: 'success' });
        setNewCouponCode('');
        setShowAddCoupon(false);
        fetchCoupons();
      } else {
        throw new Error(data.error || 'فشل إنشاء الكود');
      }
    } catch (err: any) {
      setToast({ text: err.message || 'خطأ أثناء إنشاء الكود', type: 'error' });
    }
  };

  // Delete Coupon
  const handleDeleteCoupon = (code: string) => {
    setPendingDeleteCoupon(code);
  };

  const confirmDeleteCoupon = async () => {
    const code = pendingDeleteCoupon;
    if (!code) return;
    setPendingDeleteCoupon(null);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/coupons/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        setToast({ text: 'تم حذف كود الخصم بنجاح.', type: 'success' });
        fetchCoupons();
      } else {
        setToast({ text: 'تعذر حذف كود الخصم.', type: 'error' });
      }
    } catch {
      setToast({ text: 'فشل حذف كود الخصم.', type: 'error' });
    }
  };

  // Filter orders
  const filteredOrders = orders.filter((o) => {
    if (orderFilter !== 'all' && o.status !== orderFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      o.id.toLowerCase().includes(q) ||
      o.studentName.toLowerCase().includes(q) ||
      o.studentPhone.includes(q) ||
      o.senderPhone.includes(q) ||
      o.courseTitle.toLowerCase().includes(q) ||
      (o.transactionId && o.transactionId.toLowerCase().includes(q))
    );
  });

  // Calculate Metrics
  const totalOrdersCount = orders.length;
  const pendingOrdersCount = orders.filter((o) => o.status === 'Pending').length;
  const completedOrdersCount = orders.filter((o) => o.status === 'Completed').length;
  const totalRevenue = orders
    .filter((o) => o.status === 'Completed')
    .reduce((acc, curr) => acc + (curr.finalAmount || 0), 0);

  return (
    <div className="space-y-8 animate-fadeIn pb-16">
      {/* Toast Feedback */}
      {toast && (
        <div
          className={`p-4 rounded-2xl text-white text-xs sm:text-sm font-bold flex items-center justify-between shadow-xl transition-all ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-[#E31B23]'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="p-1 rounded-lg hover:bg-white/20">
            ✕
          </button>
        </div>
      )}

      {/* رأس الصفحة — بنفس ستايل كروت المنصة */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
              بوابة فودافون كاش
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">
              طلبات تحويل الطلاب وأكواد الخصم — التحويلات بتتفعل بعد مراجعة رقم العملية.
            </p>
          </div>
          <button
            onClick={() => {
              fetchGatewayData();
              fetchCoupons();
              setToast({ text: 'تم تحديث البيانات في الوقت الفعلي ✅', type: 'success' });
            }}
            className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors flex items-center gap-2 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loadingOrders ? 'animate-spin' : ''}`} />
            <span>تحديث البيانات</span>
          </button>
        </div>

        {loadError && (
          <div className="p-3.5 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/30 text-[#B5121B] dark:text-white flex items-center justify-between gap-3 text-xs font-bold">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#E31B23]" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                fetchGatewayData();
                fetchCoupons();
              }}
              className="px-3 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-[11px] shrink-0 cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center shrink-0">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">إجمالي الطلبات</p>
              <p className="text-2xl font-black text-slate-900 dark:text-white">{totalOrdersCount}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">في الانتظار</p>
              <p className="text-2xl font-black text-slate-900 dark:text-white">{pendingOrdersCount}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">مكتمل</p>
              <p className="text-2xl font-black text-slate-900 dark:text-white">{completedOrdersCount}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
              <DollarSign className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">إجمالي المتحصلات</p>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                {(Number(totalRevenue) || 0).toLocaleString()} <span className="text-sm font-bold">ج.م</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Secondary Tabs Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          onClick={() => setActiveSubTab('orders')}
          className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
            activeSubTab === 'orders'
              ? 'bg-[#E31B23] text-white shadow-md'
              : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <FileText className={`w-4 h-4 ${activeSubTab === 'orders' ? 'text-white' : 'text-[#E31B23]'}`} />
          <span>طلبات تحويل فودافون كاش ({orders.length})</span>
          {pendingOrdersCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
              {pendingOrdersCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('coupons')}
          className={`px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
            activeSubTab === 'coupons'
              ? 'bg-[#E31B23] text-white shadow-md'
              : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <Tag className={`w-4 h-4 ${activeSubTab === 'coupons' ? 'text-white' : 'text-[#E31B23]'}`} />
          <span>أكواد الخصم والكوبونات ({coupons.length})</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 1. ORDERS MANAGEMENT TAB */}
      {/* ========================================================================= */}
      {activeSubTab === 'orders' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                سجل طلبات تحويلات فودافون كاش اليدوية
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-1">
                تتبع حالة عمليات تحويل الطلاب، مع إمكانية التحقق والتفعيل التلقائي أو اليدوي الفوري.
              </p>
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setOrderFilter('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  orderFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                الكل ({orders.length})
              </button>

              <button
                onClick={() => setOrderFilter('Pending')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  orderFilter === 'Pending'
                    ? 'bg-amber-500 text-slate-950 font-black'
                    : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                قيد الانتظار ({pendingOrdersCount})
              </button>

              <button
                onClick={() => setOrderFilter('Completed')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  orderFilter === 'Completed'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                مكتمل ومفعل ({completedOrdersCount})
              </button>

              <button
                onClick={() => setOrderFilter('Rejected')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  orderFilter === 'Rejected'
                    ? 'bg-[#E31B23] text-white'
                    : 'bg-[#E31B23]/10 text-[#B5121B] dark:text-[#FFFFFF] hover:bg-[#E31B23]/15'
                }`}
              >
                مرفوض ({orders.filter((o) => o.status === 'Rejected').length})
              </button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم الطالب، رقم الهاتف، رقم العملية، أو عنوان الكورس..."
              className="w-full pl-4 pr-11 py-3.5 rounded-2xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#E31B23]/20 focus:border-[#E31B23] bg-slate-50/50"
            />
            <Search className="w-4 h-4 text-slate-400 absolute right-4 top-4 pointer-events-none" />
          </div>

          {/* Orders Table */}
          {loadingOrders ? (
            <div className="py-16 text-center text-slate-400 space-y-2">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[#E31B23]" />
              <p className="text-xs font-bold">جاري تحميل سجل الطلبات...</p>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-3 bg-slate-50 rounded-2xl border border-slate-200">
              <FileText className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-600">لا توجد طلبات تطابق معايير البحث الحالية.</p>
              <p className="text-xs text-slate-400">ستظهر هنا أي طلبات دفع يقوم بها الطلاب عبر فودافون كاش.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-black">
                    <th className="p-3.5">الطلب والتاريخ</th>
                    <th className="p-3.5">الطالب</th>
                    <th className="p-3.5">الكورس والمبلغ</th>
                    <th className="p-3.5">بيانات التحويل والإيصال</th>
                    <th className="p-3.5">الحالة</th>
                    <th className="p-3.5 text-center">التفعيل بضغطة زر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="p-3.5 space-y-1">
                        <span className="font-mono text-[11px] font-bold text-slate-700 block select-all">
                          #{order.id}
                        </span>
                        <span className="text-[10px] text-slate-400 block font-mono">
                          {order.createdAt && !Number.isNaN(new Date(order.createdAt).getTime())
                            ? new Date(order.createdAt).toLocaleString('ar-EG', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : '—'}
                        </span>
                      </td>

                      <td className="p-3.5 space-y-1">
                        <div className="font-bold text-slate-900">{formatStudentDisplayName(order.studentName)}</div>
                        <div className="text-[10px] font-mono text-slate-500" dir="ltr">
                          {order.studentPhone || 'بدون هاتف'}
                        </div>
                      </td>

                      <td className="p-3.5 space-y-1">
                        <div className="font-bold text-slate-900 truncate max-w-xs">{order.courseTitle}</div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-[#E31B23] font-mono text-xs">
                            {order.finalAmount} ج.م
                          </span>
                          {order.discountAmount > 0 && (
                            <span className="text-[10px] text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded font-bold">
                              خصم {order.discountAmount} ج.م
                            </span>
                          )}
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                              order.paymentMethod === 'instapay'
                                ? 'bg-[#F3F4F6] dark:bg-[#27272A] text-[#151515] dark:text-[#FFFFFF]'
                                : 'bg-[#E31B23]/10 text-[#B5121B] dark:text-[#FFFFFF]'
                            }`}
                          >
                            {order.paymentMethod === 'instapay' ? 'InstaPay ⚡' : 'فودافون كاش 📱'}
                          </span>
                        </div>
                      </td>

                      <td className="p-3.5 space-y-1.5">
                        <div className="text-[11px] text-slate-700">
                          <span className="text-slate-400 text-[10px]">محول من: </span>
                          <span className="font-mono font-bold select-all" dir="ltr">
                            {order.senderPhone}
                          </span>
                        </div>
                        {order.transactionId && (
                          <div className="text-[11px] text-[#E31B23]">
                            <span className="text-slate-400 text-[10px]">رقم العملية: </span>
                            <span className="font-mono font-bold select-all bg-[#E31B23]/10 px-1.5 py-0.5 rounded">
                              {order.transactionId}
                            </span>
                          </div>
                        )}
                        {order.receiptImageUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewReceiptOrder(order)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-black transition cursor-pointer"
                          >
                            <img
                              src={order.receiptImageUrl}
                              alt="إيصال"
                              className="w-5 h-5 rounded object-cover border border-amber-400"
                            />
                            <span>عرض صورة الإيصال المرفق 🔍</span>
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400 block">بدون صورة إيصال</span>
                        )}
                      </td>

                      <td className="p-3.5">
                        {order.status === 'Completed' ? (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>مكتمل ومفعل ✅</span>
                          </span>
                        ) : order.status === 'Pending' ? (
                          <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black inline-flex items-center gap-1 animate-pulse">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span>بانتظار مراجعة الإيصال ⏳</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-[#E31B23]/10 text-[#B5121B] dark:text-[#FFFFFF] text-[11px] font-black inline-flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5 text-[#E31B23]" />
                            <span>مرفوض</span>
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-center">
                        {order.status === 'Pending' ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleApproveOrder(order.id)}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black transition-all flex items-center gap-1 cursor-pointer shadow-sm"
                              title="قبول الإيصال وتفعيل الكورس للطالب فوراً"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>قبول وتفعيل فوراً</span>
                            </button>

                            <button
                              onClick={() => handleRejectOrder(order.id)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#B5121B] dark:text-[#FFFFFF] text-[11px] font-black transition-all flex items-center gap-1 cursor-pointer"
                              title="رفض الطلب"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 font-bold block">
                            {order.status === 'Completed' ? 'تم فتح الكورس للطالب ✓' : 'تم الرفض'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Receipt Full-Screen Review Modal */}
          {previewReceiptOrder && (
            <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
              <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="font-black text-base text-slate-900">
                      مراجعة إيصال الدفع - {formatStudentDisplayName(previewReceiptOrder.studentName)}
                    </h4>
                    <p className="text-xs font-bold text-slate-500">
                      {previewReceiptOrder.courseTitle} • المطلوب: {previewReceiptOrder.finalAmount} ج.م
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewReceiptOrder(null)}
                    className="px-3 py-1 rounded-xl bg-slate-100 text-slate-600 font-black text-xs cursor-pointer"
                  >
                    إغلاق ✕
                  </button>
                </div>

                <div className="bg-slate-900 rounded-2xl p-3 flex items-center justify-center max-h-96 overflow-auto">
                  {previewReceiptOrder.receiptImageUrl ? (
                    <img
                      src={previewReceiptOrder.receiptImageUrl}
                      alt="صورة إيصال التحويل"
                      className="max-h-80 object-contain rounded-xl"
                    />
                  ) : (
                    <p className="text-xs text-slate-400 py-10">لا توجد صورة مرفقة</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-200 font-bold">
                  <div>
                    <span className="text-slate-400 block">محول من رقم:</span>
                    <span className="font-mono font-black text-slate-900">{previewReceiptOrder.senderPhone}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">طريقة التحويل:</span>
                    <span className="font-black text-[#E31B23]">
                      فودافون كاش (Vodafone Cash)
                    </span>
                  </div>
                </div>

                {previewReceiptOrder.status === 'Pending' && (
                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => handleApproveOrder(previewReceiptOrder.id)}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3 rounded-2xl text-xs sm:text-sm shadow-lg transition cursor-pointer"
                    >
                      ✅ قبول الإيصال وتفعيل الكورس فوراً
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectOrder(previewReceiptOrder.id)}
                      className="px-5 bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#B5121B] dark:text-[#FFFFFF] font-black py-3 rounded-2xl text-xs sm:text-sm transition cursor-pointer"
                    >
                      ❌ رفض الطلب
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. COUPONS / PROMO CODES TAB */}
      {/* ========================================================================= */}
      {activeSubTab === 'coupons' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                إدارة أكواد الخصم والكوبونات (Promo Codes)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-1">
                أنشئ كوبونات خصم لطلابك بنسبة مئوية أو بمبلغ ثابت تُطبق فورياً في صفحة الدفع.
              </p>
            </div>

            <button
              onClick={() => setShowAddCoupon(!showAddCoupon)}
              className="px-4 py-2.5 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-all flex items-center gap-2 cursor-pointer shadow-md shadow-[#E31B23]/20 self-start"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة كود خصم جديد</span>
            </button>
          </div>

          {/* Add Coupon Form */}
          {showAddCoupon && (
            <form onSubmit={handleCreateCoupon} className="p-5 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-4 animate-fadeIn">
              <h4 className="text-sm font-black text-slate-900">بيانات كود الخصم الجديد</h4>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">كود الخصم (رمز الكوبون):</label>
                  <input
                    type="text"
                    value={newCouponCode}
                    onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
                    placeholder="مثال: PHYSICS2027"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono font-bold text-xs uppercase focus:ring-2 focus:ring-[#E31B23]"
                    required
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">نوع الخصم:</label>
                  <select
                    value={newDiscountType}
                    onChange={(e) => setNewDiscountType(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold text-xs bg-white"
                  >
                    <option value="percentage">نسبة مئوية (%)</option>
                    <option value="fixed">مبلغ ثابت (ج.م)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">قيمة الخصم:</label>
                  <input
                    type="number"
                    value={newDiscountValue}
                    onChange={(e) => setNewDiscountValue(e.target.value ? Number(e.target.value) : '')}
                    placeholder="مثال: 20"
                    min="1"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono font-bold text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">أقصى عدد مرات استخدام:</label>
                  <input
                    type="number"
                    value={newMaxUses}
                    onChange={(e) => setNewMaxUses(e.target.value)}
                    placeholder="200"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono font-bold text-xs"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">ملاحظة / وصف (اختياري):</label>
                  <input
                    type="text"
                    value={newCouponNote}
                    onChange={(e) => setNewCouponNote(e.target.value)}
                    placeholder="خصم أوائل دفعة 2027"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-all cursor-pointer shadow-sm"
                >
                  حفظ وتفعيل الكود
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCoupon(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-300 transition-all cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          {/* Coupons Table */}
          {loadingCoupons ? (
            <div className="py-12 text-center text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#E31B23]" />
            </div>
          ) : coupons.length === 0 ? (
            <div className="py-12 text-center text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">
              <Tag className="w-8 h-8 mx-auto text-slate-300 mb-2" />
              <p className="text-xs font-bold text-slate-600">لا توجد أكواد خصم حالية. أضف أول كود الآن.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-black">
                    <th className="p-3">الكود</th>
                    <th className="p-3">الخصم</th>
                    <th className="p-3">الاستخدامات</th>
                    <th className="p-3">الملاحظات</th>
                    <th className="p-3 text-center">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {coupons.map((c) => (
                    <tr key={c.id || c.code} className="hover:bg-slate-50">
                      <td className="p-3">
                        <span className="font-mono font-black text-[#E31B23] bg-[#E31B23]/10 px-2 py-1 rounded select-all">
                          {c.code}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-slate-900">
                          {c.discountType === 'percentage' ? `${c.discountValue}%` : `${c.discountValue} ج.م`}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-slate-600">
                        {c.usedCount || 0} / {c.maxUses || 'غير محدود'}
                      </td>
                      <td className="p-3 text-slate-500">{c.note || '-'}</td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => handleDeleteCoupon(c.code)}
                          className="p-1.5 rounded-lg text-[#E31B23] hover:bg-[#E31B23]/15 transition-all cursor-pointer"
                          title="حذف الكوبون"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteCoupon)}
        title="حذف كود الخصم"
        message={`هل أنت متأكد من حذف كود الخصم (${pendingDeleteCoupon || ''})؟`}
        confirmLabel="حذف الكود"
        onConfirm={confirmDeleteCoupon}
        onCancel={() => setPendingDeleteCoupon(null)}
      />
    </div>
  );
};
