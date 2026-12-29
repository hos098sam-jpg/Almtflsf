import React from 'react';
import { CheckCircle2, ShieldCheck, Users } from 'lucide-react';
import type { PlatformUser, StaffProfile } from '../types';

interface TeamTabProps {
  profile: StaffProfile;
  users: PlatformUser[];
}

export const TeamTab: React.FC<TeamTabProps> = ({ profile, users }) => {
  const assistants = users.filter((u) => String(u.role || '').toLowerCase() === 'assistant');

  const permissionItems = [
    'إنشاء وتعديل وحذف الكورسات والدروس',
    'رفع الفيديوهات على خوادم الفيديو والتبديل بين الحسابين',
    'رفع ملفات PDF وبناء امتحانات الدروس والكورسات',
    'متابعة الطلاب وتفعيل وإلغاء الاشتراكات ومنح محاولات الامتحان',
    'توليد وإدارة أكواد تفعيل الكورسات',
    'تصحيح الأسئلة المقالية واعتماد الدرجات النهائية',
    'إدارة الحصص المباشرة والرد على رسائل الطلاب وأسئلة الدروس',
  ];

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
          حساب المعلمة وفريق المساعدين
        </h1>
        <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
          بيانات الحساب والصلاحيات المعتمدة وحسابات المساعدين المرتبطة بالمنصة
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 space-y-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/30 flex items-center justify-center text-[#E31B23]">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-black text-[#151515] dark:text-white">{profile.name}</h2>
              <p className="text-xs text-[#52525B] dark:text-neutral-400">
                {profile.subject || 'الفلسفة والمنطق'} · {profile.email}
              </p>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-200 dark:border-neutral-800 pt-3">
            <h3 className="text-xs font-black text-[#151515] dark:text-neutral-300">الصلاحيات المفعّلة</h3>
            <ul className="space-y-2">
              {permissionItems.map((label) => (
                <li key={label} className="text-xs text-[#151515] dark:text-neutral-200 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 space-y-4 shadow-xs">
          <h2 className="text-base font-black text-[#151515] dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-[#E31B23]" />
            <span>المساعدون ({assistants.length})</span>
          </h2>
          {assistants.length === 0 ? (
            <div className="rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-dashed border-slate-200 dark:border-neutral-800 py-10 text-center">
              <p className="text-xs font-bold text-[#52525B] dark:text-neutral-400">
                لا توجد حسابات مساعدين مسجلة حالياً.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-neutral-800">
              {assistants.map((a) => (
                <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-[#151515] dark:text-white">{a.name}</p>
                    <p className="text-[#52525B] dark:text-neutral-400 mt-0.5">{a.email || a.phone || '—'}</p>
                  </div>
                  <span className="text-[#151515] dark:text-neutral-300 font-bold px-2.5 py-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800">
                    {a.assistantSpecialty === 'essay_grading'
                      ? 'تصحيح المقالي'
                      : a.assistantSpecialty === 'content_management'
                      ? 'إدارة المحتوى'
                      : 'دعم الطلاب'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
