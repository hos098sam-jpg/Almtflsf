import React, { useEffect, useState } from 'react';
import {
  Users,
  CreditCard,
  KeyRound,
  Settings,
  MessageSquare,
  LogOut,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertCircle,
  Link2,
} from 'lucide-react';
import { callEdgeFunction, getSupabase } from './lib/supabase';
import { LoginView } from './components/LoginView';
import type {
  AccessCodeRow,
  AdminProfile,
  ParentLinkRow,
  PlatformUserRow,
  SubscriptionRow,
  SupportMessageRow,
  SupportTicketRow,
} from './types';

type AdminTab = 'users' | 'subscriptions' | 'codes' | 'settings' | 'tickets';

export default function App() {
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [accessToken, setAccessToken] = useState('');
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<AdminTab>('users');

  const [users, setUsers] = useState<PlatformUserRow[]>([]);
  const [parentLinks, setParentLinks] = useState<ParentLinkRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [accessCodes, setAccessCodes] = useState<AccessCodeRow[]>([]);
  const [settingsJson, setSettingsJson] = useState('{}');
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [activeTicket, setActiveTicket] = useState<SupportTicketRow | null>(null);
  const [messages, setMessages] = useState<SupportMessageRow[]>([]);
  const [replyText, setReplyText] = useState('');

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Forms
  const [newParentPhone, setNewParentPhone] = useState('');
  const [newLinkStudentId, setNewLinkStudentId] = useState('');
  const [grantUserId, setGrantUserId] = useState('');
  const [grantCourseId, setGrantCourseId] = useState('');
  const [newCodeCourseId, setNewCodeCourseId] = useState('');
  const [newCodeCount, setNewCodeCount] = useState('1');

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setBooting(false);
      return;
    }
    sb.auth
      .getSession()
      .then(async ({ data }) => {
        const session = data.session;
        if (!session) {
          setBooting(false);
          return;
        }
        const { data: userRow } = await sb
          .from('platform_users')
          .select('id, auth_uid, name, email, phone, role, status')
          .eq('auth_uid', session.user.id)
          .maybeSingle();
        if (userRow && String(userRow.role || '').toLowerCase() === 'admin') {
          setProfile(userRow as AdminProfile);
          setAccessToken(session.access_token);
        } else {
          await sb.auth.signOut().catch(() => {});
        }
      })
      .finally(() => setBooting(false));
  }, []);

  const loadAll = async () => {
    if (!profile || !accessToken) return;
    setErrorMsg(null);
    const [uRes, pRes, subRes, codeRes, setRes, tRes] = await Promise.all([
      callEdgeFunction('admin-users', { action: 'list' }, accessToken),
      callEdgeFunction('admin-users', { action: 'list_parent_links' }, accessToken),
      callEdgeFunction('admin-subscriptions', { action: 'list' }, accessToken),
      callEdgeFunction('admin-subscriptions', { action: 'list_codes' }, accessToken),
      callEdgeFunction('admin-settings', { action: 'get' }, accessToken),
      callEdgeFunction('support-tickets', { action: 'list' }, accessToken),
    ]);
    if (uRes.ok && Array.isArray(uRes.data?.users)) setUsers(uRes.data.users);
    if (pRes.ok && Array.isArray(pRes.data?.links)) setParentLinks(pRes.data.links);
    if (subRes.ok && Array.isArray(subRes.data?.subscriptions)) setSubscriptions(subRes.data.subscriptions);
    if (codeRes.ok && Array.isArray(codeRes.data?.codes)) setAccessCodes(codeRes.data.codes);
    if (setRes.ok && setRes.data?.settings) setSettingsJson(JSON.stringify(setRes.data.settings, null, 2));
    if (tRes.ok && Array.isArray(tRes.data?.tickets)) setTickets(tRes.data.tickets);
  };

  useEffect(() => {
    if (profile && accessToken) void loadAll();
  }, [profile?.id, accessToken]);

  const handleLinkParent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callEdgeFunction(
      'admin-users',
      { action: 'link_parent', parentPhone: newParentPhone.trim(), studentId: newLinkStudentId.trim() },
      accessToken
    );
    if (res.ok) {
      setNewParentPhone('');
      setNewLinkStudentId('');
      setStatusMsg('تم ربط رقم ولي الأمر بالطالب وتسجيل العملية في audit_log.');
      await loadAll();
    } else {
      setErrorMsg(res.data?.error || 'تعذر ربط ولي الأمر.');
    }
  };

  const handleGrantSub = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callEdgeFunction(
      'admin-subscriptions',
      { action: 'grant', userId: grantUserId.trim(), courseId: grantCourseId.trim() },
      accessToken
    );
    if (res.ok) {
      setGrantUserId('');
      setGrantCourseId('');
      setStatusMsg('تم تفعيل الاشتراك وتسجيله في audit_log.');
      await loadAll();
    } else {
      setErrorMsg(res.data?.error || 'تعذر تفعيل الاشتراك.');
    }
  };

  const handleCreateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callEdgeFunction(
      'admin-subscriptions',
      { action: 'create_codes', courseId: newCodeCourseId.trim(), count: Number(newCodeCount) || 1 },
      accessToken
    );
    if (res.ok) {
      setStatusMsg('تم توليد أكواد الوصول بنجاح.');
      await loadAll();
    } else {
      setErrorMsg(res.data?.error || 'تعذر توليد الأكواد.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed = JSON.parse(settingsJson);
      const res = await callEdgeFunction('admin-settings', { action: 'update', key: 'settings', value: parsed }, accessToken);
      if (res.ok) setStatusMsg('تم حفظ الإعدادات وتسجيل العملية في audit_log.');
      else setErrorMsg(res.data?.error || 'تعذر حفظ الإعدادات.');
    } catch {
      setErrorMsg('صيغة JSON غير صالحة.');
    }
  };

  const handleOpenTicket = async (t: SupportTicketRow) => {
    setActiveTicket(t);
    const res = await callEdgeFunction('support-tickets', { action: 'messages', ticketId: t.id }, accessToken);
    if (res.ok && Array.isArray(res.data?.messages)) setMessages(res.data.messages);
  };

  const handleReplyTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    const res = await callEdgeFunction(
      'support-tickets',
      { action: 'reply', ticketId: activeTicket.id, body: replyText.trim() },
      accessToken
    );
    if (res.ok) {
      setReplyText('');
      await handleOpenTicket(activeTicket);
      setStatusMsg('تم إرسال رد الإدارة.');
    } else {
      setErrorMsg('تعذر إرسال الرد.');
    }
  };

  const handleLogout = async () => {
    const sb = getSupabase();
    if (sb) await sb.auth.signOut().catch(() => {});
    setProfile(null);
    setAccessToken('');
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0D0D0F] text-white">
        <RefreshCw className="w-7 h-7 animate-spin text-[#E31B23]" />
      </div>
    );
  }

  if (!profile) {
    return (
      <LoginView
        onAuthenticated={(p, token) => {
          setProfile(p);
          setAccessToken(token);
        }}
      />
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'users', label: 'المستخدمون وأولياء الأمور', icon: <Users className="w-4 h-4" /> },
    { id: 'subscriptions', label: 'المدفوعات والاشتراكات', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'codes', label: 'أكواد الوصول', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'settings', label: 'إعدادات المنصة', icon: <Settings className="w-4 h-4" /> },
    { id: 'tickets', label: 'تذاكر الدعم', icon: <MessageSquare className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#0D0D0F] text-white flex flex-col md:flex-row" dir="rtl">
      <aside className="w-full md:w-64 bg-[#16161A] border-b md:border-b-0 md:border-l border-neutral-800 p-4 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="p-3 rounded-2xl bg-[#0D0D0F] border border-neutral-800">
            <h2 className="font-black text-sm">تطبيق الأدمن المستقل</h2>
            <p className="text-[11px] text-neutral-400 truncate mt-0.5">{profile.email}</p>
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                  tab === item.id ? 'bg-[#E31B23] text-white' : 'text-neutral-300 hover:bg-neutral-800'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="flex-1 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            تحديث
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex-1 py-2 rounded-xl bg-[#E31B23]/20 hover:bg-[#E31B23]/30 text-[#E31B23] text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            خروج
          </button>
        </div>
      </aside>

      <main className="flex-1 p-5 sm:p-8 space-y-5 overflow-y-auto">
        {statusMsg && (
          <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-700 text-emerald-200 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#E31B23]/15 border border-[#E31B23]/40 text-white text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#E31B23] shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {tab === 'users' && (
          <section className="space-y-6">
            <h1 className="text-xl font-black">إدارة المستخدمين ({users.length})</h1>
            <form onSubmit={handleLinkParent} className="p-4 rounded-2xl bg-[#16161A] border border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={newParentPhone}
                onChange={(e) => setNewParentPhone(e.target.value)}
                placeholder="رقم ولي الأمر (01XXXXXXXXX)"
                required
                className="p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
              />
              <input
                value={newLinkStudentId}
                onChange={(e) => setNewLinkStudentId(e.target.value)}
                placeholder="معرف الطالب (student_id)"
                required
                className="p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
              />
              <button type="submit" className="py-2 rounded-xl bg-[#E31B23] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer">
                <Link2 className="w-3.5 h-3.5" />
                ربط ولي الأمر
              </button>
            </form>
            <div className="overflow-x-auto bg-[#16161A] border border-neutral-800 rounded-2xl">
              <table className="w-full text-xs text-right">
                <thead className="bg-[#0D0D0F] text-neutral-400">
                  <tr>
                    <th className="p-3">الاسم</th>
                    <th className="p-3">الدور</th>
                    <th className="p-3">الهاتف</th>
                    <th className="p-3">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="p-3 font-bold">{u.name}</td>
                      <td className="p-3">{u.role}</td>
                      <td className="p-3 font-mono" dir="ltr">{u.phone || '—'}</td>
                      <td className="p-3">{u.status || 'active'}</td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr><td colSpan={4} className="p-6 text-center text-neutral-400">لا توجد بيانات مستخدمين محملة.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {parentLinks.length > 0 && (
              <div className="p-4 rounded-2xl bg-[#16161A] border border-neutral-800 space-y-2">
                <h2 className="text-sm font-black">روابط أولياء الأمور المعتمدة ({parentLinks.length})</h2>
                {parentLinks.map((l) => (
                  <div key={l.id} className="text-xs flex justify-between bg-[#0D0D0F] p-2.5 rounded-xl">
                    <span className="font-mono" dir="ltr">{l.parent_phone}</span>
                    <span>← {l.student_id}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'subscriptions' && (
          <section className="space-y-4">
            <h1 className="text-xl font-black">المدفوعات والاشتراكات ({subscriptions.length})</h1>
            <form onSubmit={handleGrantSub} className="p-4 rounded-2xl bg-[#16161A] border border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                placeholder="معرف المستخدم (user_id)"
                required
                className="p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
              />
              <input
                value={grantCourseId}
                onChange={(e) => setGrantCourseId(e.target.value)}
                placeholder="معرف الكورس (course_id)"
                required
                className="p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
              />
              <button type="submit" className="py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                تفعيل اشتراك
              </button>
            </form>
            <div className="space-y-2">
              {subscriptions.map((s) => (
                <div key={s.id} className="p-3 rounded-xl bg-[#16161A] border border-neutral-800 flex justify-between text-xs">
                  <span>{s.user_id} → {s.course_id}</span>
                  <span className="text-emerald-400 font-bold">{s.status}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'codes' && (
          <section className="space-y-4">
            <h1 className="text-xl font-black">أكواد الوصول ({accessCodes.length})</h1>
            <form onSubmit={handleCreateCodes} className="p-4 rounded-2xl bg-[#16161A] border border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={newCodeCourseId}
                onChange={(e) => setNewCodeCourseId(e.target.value)}
                placeholder="معرف الكورس"
                required
                className="p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
              />
              <input
                type="number"
                min={1}
                max={100}
                value={newCodeCount}
                onChange={(e) => setNewCodeCount(e.target.value)}
                placeholder="العدد"
                className="p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
              />
              <button type="submit" className="py-2 rounded-xl bg-[#E31B23] text-white text-xs font-bold cursor-pointer">
                توليد أكواد
              </button>
            </form>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {accessCodes.map((c) => (
                <div key={c.id} className="p-2.5 rounded-xl bg-[#16161A] border border-neutral-800 text-xs font-mono text-center">
                  <div>{c.code}</div>
                  <div className="text-[10px] text-neutral-400">{c.is_used ? 'مستخدم' : 'متاح'}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section className="space-y-4">
            <h1 className="text-xl font-black">إعدادات المنصة (Edge Function)</h1>
            <form onSubmit={handleSaveSettings} className="space-y-3">
              <textarea
                rows={12}
                value={settingsJson}
                onChange={(e) => setSettingsJson(e.target.value)}
                dir="ltr"
                className="w-full p-4 rounded-2xl bg-[#16161A] border border-neutral-800 font-mono text-xs text-white"
              />
              <button type="submit" className="px-6 py-2.5 rounded-xl bg-[#E31B23] text-white text-xs font-bold cursor-pointer">
                حفظ الإعدادات
              </button>
            </form>
          </section>
        )}

        {tab === 'tickets' && (
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="space-y-2 bg-[#16161A] border border-neutral-800 rounded-2xl p-4">
              <h2 className="text-sm font-black">تذاكر الدعم ({tickets.length})</h2>
              {tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleOpenTicket(t)}
                  className={`w-full text-right p-3 rounded-xl border text-xs cursor-pointer ${
                    activeTicket?.id === t.id ? 'border-[#E31B23] bg-[#E31B23]/10' : 'border-neutral-800 bg-[#0D0D0F]'
                  }`}
                >
                  <div className="font-bold">{t.student_name}</div>
                  <div className="text-neutral-400 truncate mt-0.5">{t.last_message_text || '—'}</div>
                </button>
              ))}
            </div>
            <div className="lg:col-span-2 bg-[#16161A] border border-neutral-800 rounded-2xl p-4 flex flex-col gap-3 min-h-[360px]">
              {activeTicket ? (
                <>
                  <div className="border-b border-neutral-800 pb-2">
                    <h3 className="font-black text-sm">{activeTicket.student_name}</h3>
                    <p className="text-[11px] text-neutral-400">{activeTicket.student_phone || '—'}</p>
                  </div>
                  <div className="flex-1 space-y-2 overflow-y-auto">
                    {messages.map((m) => (
                      <div key={m.id} className={`p-3 rounded-xl text-xs max-w-[85%] ${m.sender_role === 'student' ? 'bg-[#0D0D0F] mr-auto' : 'bg-[#E31B23]/20 ml-auto'}`}>
                        <div className="text-[10px] text-neutral-400 mb-0.5">{m.sender_name || m.sender_role}</div>
                        <p>{m.body}</p>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleReplyTicket} className="flex gap-2">
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="اكتب رد الإدارة..."
                      className="flex-1 p-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-xs text-white"
                    />
                    <button type="submit" className="px-4 py-2 rounded-xl bg-[#E31B23] text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                      <Send className="w-3.5 h-3.5" />
                      إرسال
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-neutral-400">
                  اختر تذكرة لعرض الرسائل والرد عليها.
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
