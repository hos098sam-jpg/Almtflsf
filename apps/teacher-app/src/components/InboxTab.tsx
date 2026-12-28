import React, { useState } from 'react';
import { CheckCircle2, HelpCircle, MessageSquare, Send, Trash2 } from 'lucide-react';
import {
  deleteLessonQA,
  markSupportTicketRead,
  replyLessonQA,
  sendSupportTicketReply,
} from '../lib/api';
import type { Course, LessonQAItem, StaffProfile, SupportChatTicket } from '../types';

interface InboxTabProps {
  profile: StaffProfile;
  accessToken: string;
  courses: Course[];
  tickets: SupportChatTicket[];
  lessonQuestions: LessonQAItem[];
  onTicketsChange: (nextTickets: SupportChatTicket[]) => void;
  onQuestionsChange: (nextQuestions: LessonQAItem[]) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const InboxTab: React.FC<InboxTabProps> = ({
  profile,
  accessToken,
  courses,
  tickets,
  lessonQuestions,
  onTicketsChange,
  onQuestionsChange,
  onNotify,
}) => {
  const [section, setSection] = useState<'tickets' | 'qa'>('tickets');
  const [activeTicketId, setActiveTicketId] = useState<string | null>(tickets[0]?.id || null);
  const [replyText, setReplyText] = useState('');
  const [qaReplies, setQaReplies] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const activeTicket = tickets.find((t) => t.id === activeTicketId) || null;

  const handleSelectTicket = async (t: SupportChatTicket) => {
    setActiveTicketId(t.id);
    if ((t.unreadByAdmin || 0) > 0) {
      await markSupportTicketRead(t.id, undefined, accessToken);
      onTicketsChange(tickets.map((item) => (item.id === t.id ? { ...item, unreadByAdmin: 0 } : item)));
    }
  };

  const handleSendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setSending(true);
    try {
      const res = await sendSupportTicketReply(activeTicket.id, replyText.trim(), accessToken);
      if (!res.ok || !res.data?.ticket) {
        onNotify(res.data?.error || 'تعذر إرسال الرد.', true);
        return;
      }
      onTicketsChange(tickets.map((t) => (t.id === activeTicket.id ? res.data.ticket! : t)));
      setReplyText('');
    } finally {
      setSending(false);
    }
  };

  const handleToggleTicketResolved = async (t: SupportChatTicket) => {
    const nextStatus = t.status === 'resolved' ? 'open' : 'resolved';
    const res = await markSupportTicketRead(t.id, nextStatus, accessToken);
    if (res.ok) {
      onTicketsChange(tickets.map((item) => (item.id === t.id ? { ...item, status: nextStatus } : item)));
      onNotify(nextStatus === 'resolved' ? 'تم إغلاق التذكرة.' : 'تمت إعادة فتح التذكرة.');
    }
  };

  const handleReplyQA = async (qaId: string) => {
    const text = (qaReplies[qaId] || '').trim();
    if (!text) return;
    setSending(true);
    try {
      const res = await replyLessonQA(qaId, text, profile.name, accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر إضافة الرد على السؤال.', true);
        return;
      }
      if (Array.isArray(res.data?.items)) {
        onQuestionsChange(res.data.items);
      } else if (res.data?.item) {
        onQuestionsChange(lessonQuestions.map((q) => (q.id === qaId ? res.data.item! : q)));
      }
      setQaReplies((prev) => ({ ...prev, [qaId]: '' }));
      onNotify('تم نشر رد المعلمة على السؤال.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteQA = async (qaId: string) => {
    const res = await deleteLessonQA(qaId, accessToken);
    if (res.ok) {
      onQuestionsChange(lessonQuestions.filter((q) => q.id !== qaId));
      onNotify('تم حذف السؤال.');
    } else {
      onNotify(res.data?.error || 'تعذر حذف السؤال.', true);
    }
  };

  const getCourseName = (id: string) => courses.find((c) => c.id === id)?.title || id;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
            رسائل الدعم وأسئلة الدروس
          </h1>
          <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
            الرد المباشر على تذاكر الطلاب وأسئلة "اسأل المعلمة" أسفل كل درس
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-2xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 shadow-xs">
          <button
            type="button"
            onClick={() => setSection('tickets')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              section === 'tickets'
                ? 'bg-[#E31B23] text-white'
                : 'text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>تذاكر الدعم ({tickets.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('qa')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              section === 'qa'
                ? 'bg-[#E31B23] text-white'
                : 'text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>أسئلة الدروس ({lessonQuestions.length})</span>
          </button>
        </div>
      </div>

      {section === 'tickets' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-4 space-y-2 max-h-[540px] overflow-y-auto shadow-xs">
            <h2 className="text-xs font-black text-[#151515] dark:text-neutral-300 pb-2 border-b border-slate-200 dark:border-neutral-800">
              المحادثات ({tickets.length})
            </h2>
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void handleSelectTicket(t)}
                className={`w-full text-right p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                  activeTicket?.id === t.id
                    ? 'border-[#E31B23] bg-[#E31B23]/10'
                    : 'border-[#E4E4E7] dark:border-neutral-800 bg-[#F3F4F6] dark:bg-[#0D0D0F] hover:border-slate-300 dark:hover:border-neutral-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#151515] dark:text-white truncate">{t.studentName}</span>
                  {(t.unreadByAdmin || 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-[#E31B23] text-white text-[10px] font-black tabular-nums">
                      {t.unreadByAdmin}
                    </span>
                  )}
                </div>
                <p className="text-[#52525B] dark:text-neutral-400 truncate mt-1">{t.lastMessageText || '—'}</p>
              </button>
            ))}
            {tickets.length === 0 && (
              <p className="text-xs text-[#52525B] dark:text-neutral-500 text-center py-8">لا توجد تذاكر دعم حالياً.</p>
            )}
          </div>

          <div className="lg:col-span-2 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 flex flex-col gap-3 min-h-[420px] shadow-xs">
            {activeTicket ? (
              <>
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-neutral-800 pb-3">
                  <div>
                    <h3 className="text-sm font-black text-[#151515] dark:text-white">{activeTicket.studentName}</h3>
                    <p className="text-[11px] text-[#52525B] dark:text-neutral-400 font-mono-num" dir="ltr">
                      {activeTicket.studentPhone || '—'} · {activeTicket.status === 'resolved' ? 'مغلقة' : 'مفتوحة'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleTicketResolved(activeTicket)}
                    className="px-3 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-800 text-xs font-bold text-[#151515] dark:text-neutral-200 flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{activeTicket.status === 'resolved' ? 'إعادة فتح' : 'إغلاق التذكرة'}</span>
                  </button>
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[340px] px-1">
                  {(activeTicket.messages || []).map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-2xl text-xs max-w-[85%] ${
                        m.sender === 'student'
                          ? 'bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 mr-auto text-[#151515] dark:text-neutral-100'
                          : 'bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/25 ml-auto text-[#151515] dark:text-white'
                      }`}
                    >
                      <div className="text-[10px] text-[#52525B] dark:text-neutral-400 mb-1 flex items-center justify-between gap-4">
                        <span className="font-bold">{m.senderName}</span>
                        <span>{m.timestamp}</span>
                      </div>
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      {m.imageUrl && (
                        <img
                          src={m.imageUrl}
                          alt="مرفق"
                          referrerPolicy="no-referrer"
                          className="mt-2 max-h-48 rounded-lg"
                        />
                      )}
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleSendTicketReply}
                  className="flex gap-2 pt-2 border-t border-slate-200 dark:border-neutral-800"
                >
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="اكتبي ردك للطالب..."
                    className="flex-1 px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs font-bold text-[#52525B] dark:text-neutral-400">
                اختر تذكرة لعرض الرسائل والرد عليها.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {lessonQuestions.map((q) => (
            <div
              key={q.id}
              className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 space-y-3 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-black text-[#151515] dark:text-white">{q.studentName}</span>
                    <span className="text-[#52525B] dark:text-neutral-400">· {getCourseName(q.courseId)}</span>
                    {q.lessonTitle && <span className="text-[#52525B] dark:text-neutral-400">· {q.lessonTitle}</span>}
                  </div>
                  <p className="text-sm font-bold text-[#151515] dark:text-neutral-100 mt-1.5">{q.questionText}</p>
                  {q.imageUrl && (
                    <img
                      src={q.imageUrl}
                      alt="سؤال الطالب"
                      referrerPolicy="no-referrer"
                      className="mt-2 max-h-48 rounded-xl border border-slate-200 dark:border-neutral-800"
                    />
                  )}
                </div>
                <button
                  type="button"
                  aria-label="حذف السؤال"
                  onClick={() => void handleDeleteQA(q.id)}
                  className="p-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {(q.replies || []).length > 0 && (
                <div className="space-y-2 border-t border-slate-200 dark:border-neutral-800 pt-3">
                  {q.replies.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-3 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs"
                    >
                      <span className="font-bold text-[#E31B23]">{rep.authorName}: </span>
                      <span className="text-[#151515] dark:text-neutral-200">{rep.text || rep.content}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  value={qaReplies[q.id] || ''}
                  onChange={(e) => setQaReplies((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="اكتبي إجابتك للطالب..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                />
                <button
                  type="button"
                  disabled={sending || !(qaReplies[q.id] || '').trim()}
                  onClick={() => void handleReplyQA(q.id)}
                  className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  رد
                </button>
              </div>
            </div>
          ))}
          {lessonQuestions.length === 0 && (
            <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-10 text-center text-xs font-bold text-[#52525B] dark:text-neutral-400 shadow-xs">
              لا توجد أسئلة طلاب على الدروس حالياً.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
