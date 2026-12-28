import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, FileCheck2, Search, X } from 'lucide-react';
import { submitEssayGrades } from '../lib/api';
import {
  calculateSubmissionReviewTotals,
  findExamInCourses,
  normalizeSubmissionRow,
} from '../utils/teacherHelpers';
import type { Course, EssayGradingResult, StudentExamSubmission } from '../types';

interface GradingTabProps {
  accessToken: string;
  courses: Course[];
  submissions: StudentExamSubmission[];
  onSubmissionsChange: (nextSubs: StudentExamSubmission[]) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const GRADING_PAGE_SIZE = 30;

export const GradingTab: React.FC<GradingTabProps> = ({
  accessToken,
  courses,
  submissions,
  onSubmissionsChange,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'under_review' | 'graded' | 'all'>('under_review');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(GRADING_PAGE_SIZE);
  const [activeSubId, setActiveSubId] = useState<string | null>(null);
  const [draftGrades, setDraftGrades] = useState<Record<string, EssayGradingResult>>({});
  const [saving, setSaving] = useState(false);

  const normalizedSubs = useMemo(
    () => submissions.map(normalizeSubmissionRow),
    [submissions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return normalizedSubs.filter((s) => {
      if (statusFilter === 'under_review' && s.status !== 'under_review') return false;
      if (statusFilter === 'graded' && s.status !== 'graded') return false;
      if (!q) return true;
      return (
        String(s.studentName || '').toLowerCase().includes(q) ||
        String(s.studentPhone || '').includes(q) ||
        String(s.examTitle || '').toLowerCase().includes(q) ||
        String(s.courseTitle || '').toLowerCase().includes(q)
      );
    });
  }, [normalizedSubs, statusFilter, search]);

  const activeSub = useMemo(
    () => normalizedSubs.find((s) => (s.id || s.submissionId) === activeSubId) || null,
    [normalizedSubs, activeSubId]
  );

  const openGradingDrawer = (sub: StudentExamSubmission) => {
    const matchedExam = findExamInCourses(courses, sub.examId);
    const essayQs = (matchedExam?.questions || []).filter((q) => q.type === 'essay');
    const initial: Record<string, EssayGradingResult> = {};

    if (essayQs.length > 0) {
      for (const q of essayQs) {
        const prev = sub.essayGrades?.[q.id];
        initial[q.id] = prev || {
          questionId: q.id,
          awardedMarks: 0,
          maxMarks: Number(q.marks) || 10,
          feedback: '',
          strengths: [],
          missingPoints: [],
          improvementTip: '',
        };
      }
    } else {
      for (const qId of Object.keys(sub.essayAnswers || {})) {
        const prev = sub.essayGrades?.[qId];
        initial[qId] = prev || {
          questionId: qId,
          awardedMarks: 0,
          maxMarks: Number(sub.maxScore) || 10,
          feedback: '',
          strengths: [],
          missingPoints: [],
          improvementTip: '',
        };
      }
    }

    if (Object.keys(initial).length === 0) {
      initial['manual_overall'] = sub.essayGrades?.['manual_overall'] || {
        questionId: 'manual_overall',
        awardedMarks: Number(sub.essayScore ?? 0),
        maxMarks: Number(sub.maxScore) || 100,
        feedback: sub.teacherFeedback || '',
        strengths: [],
        missingPoints: [],
        improvementTip: '',
      };
    }

    setDraftGrades(initial);
    setActiveSubId(sub.id || sub.submissionId || null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSub) return;
    const subId = activeSub.submissionId || activeSub.id || '';
    if (!subId) return;
    setSaving(true);
    try {
      const res = await submitEssayGrades(subId, draftGrades, accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر حفظ درجات التصحيح.', true);
        return;
      }
      const updated = res.data?.submission ? normalizeSubmissionRow(res.data.submission) : null;
      if (updated) {
        onSubmissionsChange(
          submissions.map((item) =>
            (item.id || item.submissionId) === subId ? updated : item
          )
        );
      }
      setActiveSubId(null);
      onNotify('تم حفظ درجات التصحيح واعتماد النتيجة للطالب.');
    } finally {
      setSaving(false);
    }
  };

  const matchedExam = activeSub ? findExamInCourses(courses, activeSub.examId) : null;
  const previewTotals = activeSub
    ? calculateSubmissionReviewTotals({ submission: activeSub, essayGrades: draftGrades })
    : null;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
          تصحيح التسليمات والمقالي ({normalizedSubs.length})
        </h1>
        <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
          مراجعة إجابات الطلاب المقالية والصور المرفقة واعتماد الدرجات النهائية
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-3.5 shadow-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#52525B] dark:text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(GRADING_PAGE_SIZE);
            }}
            placeholder="بحث باسم الطالب أو الامتحان أو الكورس..."
            className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800">
          {[
            { id: 'under_review', label: 'ينتظر التصحيح' },
            { id: 'graded', label: 'تم التصحيح' },
            { id: 'all', label: 'الكل' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setStatusFilter(opt.id as 'under_review' | 'graded' | 'all');
                setVisibleCount(GRADING_PAGE_SIZE);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                statusFilter === opt.id
                  ? 'bg-[#E31B23] text-white'
                  : 'text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {filtered.slice(0, visibleCount).map((sub) => {
          const isPending = sub.status === 'under_review';
          return (
            <div
              key={sub.id || sub.submissionId}
              className="p-5 rounded-[24px] bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 shadow-xs flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-black text-[#151515] dark:text-white">{sub.studentName || sub.studentId}</h3>
                  <span
                    className={`text-[11px] font-bold flex items-center gap-1 px-2.5 py-0.5 rounded-full border ${
                      isPending
                        ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                    }`}
                  >
                    {isPending ? (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        <span>بانتظار تصحيح المقالي</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم التصحيح</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="text-xs text-[#52525B] dark:text-neutral-400 font-bold">
                  {sub.examTitle || sub.examId} {sub.courseTitle ? `· ${sub.courseTitle}` : ''} · المحاولة #{sub.attemptNumber || 1}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-left font-mono-num text-xs">
                  <div className="font-black text-[#151515] dark:text-white">
                    {sub.totalScore} / {sub.maxScore}
                  </div>
                  <div className="text-[#52525B] dark:text-neutral-400">{sub.percentage}%</div>
                </div>
                <button
                  type="button"
                  onClick={() => openGradingDrawer(sub)}
                  className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer transition-colors"
                >
                  {isPending ? 'فتح للتصحيح' : 'عرض / تعديل الدرجة'}
                </button>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-10 text-center text-xs font-bold text-[#52525B] dark:text-neutral-400 shadow-xs">
            <FileCheck2 className="w-7 h-7 mx-auto mb-2 text-neutral-400" />
            لا توجد تسليمات مطابقة لهذا التصنيف حالياً.
          </div>
        )}

        {filtered.length > visibleCount && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + GRADING_PAGE_SIZE)}
              className="px-5 py-2.5 rounded-2xl bg-white dark:bg-[#16161A] hover:bg-[#F3F4F6] dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-800 text-xs font-black text-[#151515] dark:text-white shadow-xs cursor-pointer tabular-nums"
            >
              عرض المزيد ({filtered.length - visibleCount} تسليم متبقي)
            </button>
          </div>
        )}
      </div>

      {activeSub && previewTotals && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="w-full max-w-3xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 space-y-5 my-8 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-neutral-800 pb-3">
              <div>
                <h2 className="text-base font-black text-[#151515] dark:text-white">
                  تصحيح ورقة: {activeSub.studentName || activeSub.studentId}
                </h2>
                <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
                  {activeSub.examTitle || activeSub.examId} · درجة الاختيار من متعدد: {previewTotals.mcqScore}
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setActiveSubId(null)}
                className="p-1.5 rounded-lg text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 max-h-[60vh] overflow-y-auto pl-1">
              {Object.entries(draftGrades).map(([qId, gradeItem], idx) => {
                const questionDef = matchedExam?.questions?.find((q) => q.id === qId);
                const studentText = activeSub.essayAnswers?.[qId];
                const studentImg = activeSub.essayAnswerImages?.[qId];

                return (
                  <div
                    key={qId}
                    className="p-4 rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-black text-[#151515] dark:text-white">
                        سؤال {idx + 1}:{' '}
                        {questionDef?.questionText ||
                          (qId === 'manual_overall' ? 'التقييم المقالي العام' : `السؤال المقالي رقم ${idx + 1}`)}
                      </h3>
                      <span className="text-xs text-[#52525B] dark:text-neutral-400 font-mono-num font-bold shrink-0">
                        الحد الأقصى: {gradeItem.maxMarks}
                      </span>
                    </div>

                    {questionDef?.modelAnswer && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800/40 dark:text-emerald-200 text-xs">
                        <span className="font-bold">نموذج الإجابة: </span>
                        {questionDef.modelAnswer}
                      </div>
                    )}

                    <div className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-neutral-200 space-y-2">
                      <div className="font-bold text-[#52525B] dark:text-neutral-400">إجابة الطالب:</div>
                      <p className="whitespace-pre-wrap">{studentText || 'لا توجد إجابة نصية.'}</p>
                      {studentImg && (
                        <img
                          src={studentImg}
                          alt="إجابة الطالب المصورة"
                          referrerPolicy="no-referrer"
                          className="max-h-60 rounded-xl border border-slate-200 dark:border-neutral-700"
                        />
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-[#52525B] dark:text-neutral-400 block mb-1">
                          الدرجة الممنوحة
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={gradeItem.maxMarks}
                          step="0.5"
                          value={gradeItem.awardedMarks}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(gradeItem.maxMarks, Number(e.target.value) || 0));
                            setDraftGrades((prev) => ({
                              ...prev,
                              [qId]: { ...gradeItem, awardedMarks: val },
                            }));
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-xs text-[#151515] dark:text-white font-mono-num"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="text-[11px] font-bold text-[#52525B] dark:text-neutral-400 block mb-1">
                          ملاحظة المعلمة للطالب
                        </label>
                        <input
                          value={gradeItem.feedback}
                          onChange={(e) =>
                            setDraftGrades((prev) => ({
                              ...prev,
                              [qId]: { ...gradeItem, feedback: e.target.value },
                            }))
                          }
                          placeholder="أحسنت أو نقاط تحتاج مراجعة..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-xs text-[#151515] dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-neutral-800">
              <div className="text-xs font-bold text-[#52525B] dark:text-neutral-300 tabular-nums">
                الإجمالي المتوقع:{' '}
                <span className="text-[#151515] dark:text-white font-black">
                  {previewTotals.totalScore} / {previewTotals.maxScore} ({previewTotals.percentage}%)
                </span>{' '}
                · {previewTotals.passed ? 'ناجح' : 'راسب'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubId(null)}
                  className="px-4 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-[#151515] dark:text-neutral-300 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'جارٍ الاعتماد...' : 'اعتماد النتيجة النهائية'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
