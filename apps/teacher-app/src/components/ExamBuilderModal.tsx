import React, { useState } from 'react';
import { Image as ImageIcon, Plus, Trash2, X } from 'lucide-react';
import { uploadImageToServer } from '../lib/api';
import type { CourseExam, ExamQuestion } from '../types';

interface ExamBuilderModalProps {
  accessToken: string;
  courseId: string;
  initialExam: CourseExam;
  onSave: (exam: CourseExam) => void;
  onClose: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ExamBuilderModal: React.FC<ExamBuilderModalProps> = ({
  accessToken,
  courseId,
  initialExam,
  onSave,
  onClose,
  onNotify,
}) => {
  const [exam, setExam] = useState<CourseExam>({
    ...initialExam,
    courseId,
    questions: Array.isArray(initialExam.questions) ? [...initialExam.questions] : [],
  });
  const [uploadingQId, setUploadingQId] = useState<string | null>(null);

  const addQuestion = (type: 'mcq' | 'essay') => {
    const q: ExamQuestion = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      questionText: '',
      marks: type === 'mcq' ? 2 : 5,
      ...(type === 'mcq'
        ? { options: ['', '', '', ''], correctOptionIndex: 0 }
        : {}),
      modelAnswer: '',
    };
    setExam((prev) => ({ ...prev, questions: [...prev.questions, q] }));
  };

  const updateQuestion = (qId: string, patch: Partial<ExamQuestion>) => {
    setExam((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
    }));
  };

  const removeQuestion = (qId: string) => {
    setExam((prev) => ({
      ...prev,
      questions: prev.questions.filter((q) => q.id !== qId),
    }));
  };

  const handleUploadQImage = async (qId: string, file: File) => {
    setUploadingQId(qId);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
        reader.readAsDataURL(file);
      });
      const up = await uploadImageToServer(dataUrl, 'exam_questions', accessToken);
      updateQuestion(qId, { questionImage: up.ok && up.data?.url ? up.data.url : dataUrl });
      onNotify('تم إرفاق صورة السؤال.');
    } catch {
      onNotify('فشل تحميل صورة السؤال.', true);
    } finally {
      setUploadingQId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exam.title.trim()) return;
    onSave({
      ...exam,
      title: exam.title.trim(),
      durationMinutes: Math.max(1, Number(exam.durationMinutes) || 15),
      passingPercentage: Math.max(1, Math.min(100, Number(exam.passingPercentage) || 60)),
      maxAttempts: Math.max(1, Number(exam.maxAttempts) || 1),
    });
  };

  const totalMarks = exam.questions.reduce((sum, q) => sum + Math.max(0, Number(q.marks) || 0), 0);

  const handleUploadModelAnswerImage = async (qId: string, file: File) => {
    setUploadingQId(`model_${qId}`);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
        reader.readAsDataURL(file);
      });
      const up = await uploadImageToServer(dataUrl, 'exam_model_answers', accessToken);
      updateQuestion(qId, { modelAnswerImage: up.ok && up.data?.url ? up.data.url : dataUrl });
      onNotify('تم إرفاق صورة الإجابة النموذجية.');
    } catch {
      onNotify('فشل تحميل صورة الإجابة النموذجية.', true);
    } finally {
      setUploadingQId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-4xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 space-y-5 my-8 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-neutral-800 pb-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-black text-[#151515] dark:text-white">
              محرر الامتحان ({exam.questions.length} سؤال)
            </h2>
            <span className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 text-[#E31B23] text-xs font-black tabular-nums">
              الدرجة الكلية: {totalMarks} درجة
            </span>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">عنوان الامتحان *</label>
            <input
              required
              value={exam.title}
              onChange={(e) => setExam({ ...exam, title: e.target.value })}
              placeholder="امتحان شامل على الدرس الأول"
              className="w-full px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">المدة (دقيقة)</label>
            <input
              type="number"
              min={1}
              value={exam.durationMinutes}
              onChange={(e) => setExam({ ...exam, durationMinutes: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">المحاولات المسموحة</label>
            <input
              type="number"
              min={1}
              value={exam.maxAttempts ?? 1}
              onChange={(e) => setExam({ ...exam, maxAttempts: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 rounded-2xl p-3">
          <div className="flex items-center gap-4 text-xs">
            <label className="flex items-center gap-1.5 text-[#151515] dark:text-neutral-200 font-bold">
              <span>نسبة النجاح %</span>
              <input
                type="number"
                min={1}
                max={100}
                value={exam.passingPercentage}
                onChange={(e) => setExam({ ...exam, passingPercentage: Number(e.target.value) })}
                className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-[#151515] dark:text-white font-mono-num"
              />
            </label>
            <label className="flex items-center gap-2 text-[#151515] dark:text-neutral-200 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={exam.isPublished !== false}
                onChange={(e) => setExam({ ...exam, isPublished: e.target.checked })}
                className="accent-[#E31B23]"
              />
              <span>منشور للطلاب</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => addQuestion('mcq')}
              className="px-3 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>سؤال اختياري</span>
            </button>
            <button
              type="button"
              onClick={() => addQuestion('essay')}
              className="px-3 py-1.5 rounded-xl bg-[#151515] hover:bg-[#27272A] dark:bg-neutral-800 dark:hover:bg-neutral-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>سؤال مقالي</span>
            </button>
          </div>
        </div>

        <div className="space-y-4 max-h-[52vh] overflow-y-auto pl-1">
          {exam.questions.map((q, idx) => (
            <div
              key={q.id}
              className="p-4 rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-[#151515] dark:text-white">
                  سؤال {idx + 1} ({q.type === 'mcq' ? 'اختيار من متعدد' : 'مقالي'})
                </span>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-[#52525B] dark:text-neutral-400 font-bold flex items-center gap-1">
                    <span>الدرجة:</span>
                    <input
                      type="number"
                      min={1}
                      value={q.marks}
                      onChange={(e) => updateQuestion(q.id, { marks: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-14 px-2 py-1 rounded-lg bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-[#151515] dark:text-white font-mono-num"
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={`حذف سؤال ${idx + 1}`}
                    onClick={() => removeQuestion(q.id)}
                    className="p-1.5 rounded-lg text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <textarea
                rows={2}
                required
                value={q.questionText}
                onChange={(e) => updateQuestion(q.id, { questionText: e.target.value })}
                placeholder="اكتبي نص السؤال هنا..."
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-xs text-[#151515] dark:text-white"
              />

              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-[11px] font-bold text-[#151515] dark:text-neutral-200 flex items-center gap-1.5 cursor-pointer">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{uploadingQId === q.id ? 'جارٍ الرفع...' : 'إرفاق صورة للسؤال'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadQImage(q.id, f);
                    }}
                  />
                </label>
                {q.questionImage && (
                  <button
                    type="button"
                    onClick={() => updateQuestion(q.id, { questionImage: undefined })}
                    className="text-[11px] text-[#E31B23] hover:underline font-bold cursor-pointer"
                  >
                    إزالة الصورة
                  </button>
                )}
              </div>

              {q.type === 'mcq' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(q.options || ['', '', '', '']).map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={`correct_${q.id}`}
                          checked={(q.correctOptionIndex ?? 0) === optIdx}
                          onChange={() => updateQuestion(q.id, { correctOptionIndex: optIdx })}
                          className="accent-emerald-500 cursor-pointer shrink-0"
                          title="تحديد كإجابة صحيحة"
                        />
                        <input
                          required
                          value={opt}
                          onChange={(e) => {
                            const nextOpts = [...(q.options || ['', '', '', ''])];
                            nextOpts[optIdx] = e.target.value;
                            updateQuestion(q.id, { options: nextOpts });
                          }}
                          placeholder={`الاختيار ${optIdx + 1}`}
                          className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-xs text-[#151515] dark:text-white"
                        />
                        {(q.options?.length || 0) > 2 && (
                          <button
                            type="button"
                            aria-label={`حذف الاختيار ${optIdx + 1}`}
                            onClick={() => {
                              const currentOpts = q.options || [];
                              const nextOpts = currentOpts.filter((_, i) => i !== optIdx);
                              const prevCorrect = q.correctOptionIndex ?? 0;
                              const nextCorrect =
                                prevCorrect === optIdx
                                  ? 0
                                  : prevCorrect > optIdx
                                  ? prevCorrect - 1
                                  : prevCorrect;
                              updateQuestion(q.id, { options: nextOpts, correctOptionIndex: nextCorrect });
                            }}
                            className="p-1 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {(q.options?.length || 0) < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(q.id, { options: [...(q.options || []), ''] })
                      }
                      className="text-[11px] font-bold text-[#E31B23] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>إضافة اختيار</span>
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <input
                  value={q.modelAnswer || ''}
                  onChange={(e) => updateQuestion(q.id, { modelAnswer: e.target.value })}
                  placeholder={
                    q.type === 'mcq'
                      ? 'تفسير الإجابة الصحيحة (يظهر للطالب بعد الامتحان - اختياري)'
                      : 'نموذج الإجابة المقالية المعتمد للتصحيح...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-xs text-[#151515] dark:text-white"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-700 text-[11px] font-bold text-[#151515] dark:text-neutral-200 flex items-center gap-1.5 cursor-pointer">
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{uploadingQId === `model_${q.id}` ? 'جارٍ الرفع...' : 'صورة الإجابة النموذجية (اختياري)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadModelAnswerImage(q.id, f);
                      }}
                    />
                  </label>
                  {q.modelAnswerImage && (
                    <button
                      type="button"
                      onClick={() => updateQuestion(q.id, { modelAnswerImage: undefined })}
                      className="text-[11px] text-[#E31B23] hover:underline font-bold cursor-pointer"
                    >
                      إزالة صورة الإجابة
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          {exam.questions.length === 0 && (
            <p className="text-xs text-[#52525B] dark:text-neutral-400 text-center py-6">
              أضيفي سؤال اختياري أو مقالي لبداية بناء الامتحان.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-[#151515] dark:text-neutral-300 text-xs font-bold cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer"
          >
            حفظ الامتحان داخل الكورس
          </button>
        </div>
      </form>
    </div>
  );
};
