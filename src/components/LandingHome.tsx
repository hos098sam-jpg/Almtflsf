import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles,
  Award,
  CheckCircle2,
  ArrowLeft,
  BookOpen,
  Trophy,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Key,
  Layers,
  Clock,
  Lock,
  Unlock,
  Play,
  Users,
  Check,
  Save,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  X,
  Upload,
  Layout,
  Video,
  Image as ImageIcon,
  FileText,
  Edit3,
  Megaphone,
  ClipboardCheck,
  PlayCircle,
  ChevronLeft,
  ChevronRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Radio,
  Tv2,
  Headphones,
} from 'lucide-react';
import learningDeskImg from '../assets/images/learning_desk_visual_1795340027547.jpg';
import courseCoverFallback from '../assets/images/course_cover_fallback_1795340027848.jpg';
import { PlatformSettings, Course, AppView, User, HomeSectionConfig, CustomHomeBlock, HeroExtraItem } from '../types';
import { getStudentEnrolledCourses } from '../data/initialData';
import { compressImageFile } from '../utils/imageUtils';
const SecureVideoPlayer = lazy(() => import('./SecureVideoPlayer').then((m) => ({ default: m.SecureVideoPlayer })));
import {
  THEME_PRESETS,
  applyPlatformThemeColors,
  resetPlatformThemeColors,
} from '../utils/themeEngine';

import { toCleanUrlId } from '../utils/urlRouter';
import { CoursePostcardFrame } from './CoursePostcardFrame';
import { ConfirmDialog } from './ConfirmDialog';
import { CourseLessonManagerModal } from './CourseLessonManagerModal';
import { deleteCourseFromServer, saveCourses, syncCoursesToServer } from '../data/initialData';

interface LandingHomeProps {
  platformSettings: PlatformSettings;
  courses: Course[];
  currentUser: User | null;
  teachers?: User[];
  onNavigate: (view: AppView) => void;
  onSelectCourse: (course: Course, tab?: 'lessons' | 'enroll' | 'about') => void;
  onSelectTeacher?: (teacher: User) => void;
  onOpenAuth: (mode?: 'login' | 'signup' | 'parent') => void;
  onEnrollCourse?: (course: Course) => void;
  onDeleteTeacher?: (teacher: User) => void;
  isVisualEditMode?: boolean;
  onSaveVisualSettings?: (newSettings: PlatformSettings) => void;
  onExitVisualEditMode?: () => void;
  onUpdateCourses?: (courses: Course[]) => void;
}

const DEFAULT_HOME_SECTIONS: HomeSectionConfig[] = [
  { id: 'hero', label: 'الواجهة الترحيبية الرئيسية (Hero Banner)', visible: true },
  { id: 'courses', label: 'قسم استكشف الكورسات والمواد الدراسية', visible: true },
  { id: 'features', label: 'قسم لماذا تختار المنصة؟ (المميزات)', visible: true },
];

const PLATFORM_HIGHLIGHTS = [
  {
    icon: PlayCircle,
    title: 'فيديو + ملفات + امتحانات',
    subtitle: 'كل درس يجمع الشرح، المذكرات، والتقييم في صفحة واحدة',
  },
  {
    icon: ClipboardCheck,
    title: 'امتحانات تفاعلية بالوقت',
    subtitle: 'تصحيح فوري للأسئلة ونتيجة مفصلة مباشرة بعد التسليم',
  },
  {
    icon: ShieldCheck,
    title: 'متابعة ولي الأمر',
    subtitle: 'تقارير تفصيلية وربط فوري لمتابعة مستوى الطالب أولاً بأول',
  },
  {
    icon: Award,
    title: 'نظام تتابعي محكم',
    subtitle: 'لا يُفتح الدرس التالي إلا بعد اجتياز امتحان الحصة بنجاح',
  },
];

const WHY_CHOOSE_FEATURES = [
  {
    number: '01',
    title: 'شروحات وافية ومفصلة من الصفر',
    descBefore: 'تغطية شاملة لكل أجزاء المنهج ',
    descHighlight: 'خطوة بخطوة',
    descAfter: ' من المفاهيم الأساسية حتى أعمق تفاصيل أسئلة الفهم ونواتج التعلم الحديثة.',
    ctaLabel: 'استكشف الشرح',
    ctaAction: 'courses' as const,
    icon: BookOpen,
  },
  {
    number: '02',
    title: 'بنك أسئلة وتدريبات تفاعلية ضخمة',
    descBefore: 'آلاف الأسئلة المتدرجة والمصنفة حسب مستويات التفكير مع ',
    descHighlight: 'حل وتفسير بالفيديو',
    descAfter: ' لأصعب الأفكار والتريكات.',
    ctaLabel: 'اتدرّب الآن',
    ctaAction: 'courses' as const,
    icon: Sparkles,
  },
  {
    number: '03',
    title: 'متابعة مباشرة وتقارير لولي الأمر',
    descBefore: 'إرسال ',
    descHighlight: 'تقارير دورية عبر واتساب',
    descAfter: ' تتضمن درجات الامتحانات، نسب حضور الحصص، ومستوى التطور الدراسي.',
    ctaLabel: 'بوابة ولي الأمر',
    ctaAction: 'parent' as const,
    icon: UserCheck,
  },
  {
    number: '04',
    title: 'مذكرات وملخصات PDF شاملة',
    descBefore: '',
    descHighlight: 'مذكرات ملونة وخرائط ذهنية',
    descAfter: ' منسقة بدقة فائقة تغنيك تماماً عن أي كتب خارجية أو ملازم مشتتة.',
    ctaLabel: 'تصفّح الكورسات',
    ctaAction: 'courses' as const,
    icon: FileText,
  },
  {
    number: '05',
    title: 'حصص بث مباشر تفاعلية دورية',
    descBefore: '',
    descHighlight: 'لايفات أسبوعية تفاعلية',
    descAfter: ' لحل أسئلة الطلاب، المراجعة السريعة، وتثبيت نقاط الصعوبة في المنهج صوت وصورة.',
    ctaLabel: 'شاهد الحصص',
    ctaAction: 'courses' as const,
    icon: Radio,
  },
  {
    number: '06',
    title: 'فريق دعم علمي ومساعدين متاحين 24/7',
    descBefore: 'متابعة يومية وشات مخصص ',
    descHighlight: 'للرد الفوري',
    descAfter: ' على كل ما يواجهك في المذاكرة وحل الواجبات والاستفسارات العلمية.',
    ctaLabel: 'ابدأ رحلتك',
    ctaAction: 'courses' as const,
    icon: Headphones,
  },
];

const ScrollRevealItem: React.FC<{
  children: React.ReactNode;
  delayIndex?: number;
  side?: 'right' | 'left';
  className?: string;
  disabled?: boolean;
}> = ({ children, className = '' }) => {
  return <div className={`w-full ${className}`}>{children}</div>;
};

const INTERACTIVE_QUESTION_BANK_PATH = '/assets/media/philosophy-question-bank.html';

function getSafeInteractiveUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript|blob):/i.test(trimmed)) return null;
  if (trimmed.startsWith('/assets/media/') && !trimmed.includes('..') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

export const LandingHome: React.FC<LandingHomeProps> = ({
  platformSettings,
  courses,
  currentUser,
  teachers = [],
  onNavigate,
  onSelectCourse,
  onSelectTeacher,
  onOpenAuth,
  onEnrollCourse,
  onDeleteTeacher,
  isVisualEditMode = false,
  onSaveVisualSettings,
  onExitVisualEditMode,
  onUpdateCourses,
}) => {
  const [draftSettings, setDraftSettings] = useState<PlatformSettings>(platformSettings);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [showColorPickerModal, setShowColorPickerModal] = useState(false);
  const [isQuestionBankOpen, setIsQuestionBankOpen] = useState(false);
  const [questionBankHtml, setQuestionBankHtml] = useState<string | null>(null);
  const [isQuestionBankLoading, setIsQuestionBankLoading] = useState(false);
  const [managingCourse, setManagingCourse] = useState<Course | null>(null);
  const [courseToDelete, setCourseToDelete] = useState<Course | null>(null);
  const [isDeletingCourse, setIsDeletingCourse] = useState(false);

  const canAccessQuestionBank = Boolean(
    currentUser &&
      (currentUser.role === 'student' ||
        currentUser.role === 'admin' ||
        currentUser.role === 'teacher')
  );
  const canManageCourses = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')
  );
  const safeQuestionBankUrl = getSafeInteractiveUrl(INTERACTIVE_QUESTION_BANK_PATH);

  useEffect(() => {
    if (!isQuestionBankOpen) return;
    if (questionBankHtml) return;
    setIsQuestionBankLoading(true);
    fetch('/assets/media/philosophy-question-bank.html')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load');
        return res.text();
      })
      .then((html) => {
        setQuestionBankHtml(html);
      })
      .catch(() => {})
      .finally(() => {
        setIsQuestionBankLoading(false);
      });
  }, [isQuestionBankOpen, questionBankHtml]);

  const handleConfirmDeleteCourse = async () => {
    if (!courseToDelete) return;
    const target = courseToDelete;
    setIsDeletingCourse(true);
    try {
      await deleteCourseFromServer(target.id);
      const nextCourses = courses.filter((c) => c.id !== target.id);
      saveCourses(nextCourses, { immediate: true });
      syncCoursesToServer(nextCourses, { immediate: true }).catch(() => {});
      onUpdateCourses?.(nextCourses);
      setCourseToDelete(null);
    } catch {
      alert('حدث خطأ أثناء محاولة حذف الكورس');
    } finally {
      setIsDeletingCourse(false);
    }
  };

  const handleSaveCourseFromModal = (updatedCourse: Course) => {
    const nextCourses = courses.some((c) => c.id === updatedCourse.id)
      ? courses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
      : [updatedCourse, ...courses];
    saveCourses(nextCourses, { immediate: true });
    syncCoursesToServer(nextCourses, { immediate: true }).catch(() => {});
    onUpdateCourses?.(nextCourses);
    setManagingCourse(null);
  };

  useEffect(() => {
    if (!isQuestionBankOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsQuestionBankOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isQuestionBankOpen]);
  const [customPrimaryColor, setCustomPrimaryColor] = useState(() => localStorage.getItem('sozan_primary_color') || '#E31B23');
  const [customBgColor, setCustomBgColor] = useState(() => localStorage.getItem('sozan_bg_color') || '#0D0D0F');
  const [customTextColor, setCustomTextColor] = useState(() => localStorage.getItem('sozan_text_color') || '#FFFFFF');

  const applyColors = (pColor: string, bColor: string, tColor: string) => {
    if (!isVisualEditMode) return;
    setCustomPrimaryColor(pColor);
    setCustomBgColor(bColor);
    setCustomTextColor(tColor);
    const applied = applyPlatformThemeColors(pColor, bColor, tColor, true);
    const updatedSettings: PlatformSettings = {
      ...draftSettings,
      customTheme: {
        enabled: true,
        primaryColor: applied.primaryColor,
        bgColor: applied.bgColor,
        textColor: applied.textColor,
        updatedAt: Date.now(),
      },
    };
    setDraftSettings(updatedSettings);
    if (onSaveVisualSettings) {
      onSaveVisualSettings(updatedSettings);
    }
    setSaveToast('✅ تم تطبيق وتخصيص ألوان المنصة بالكامل بنجاح للجميع!');
    setTimeout(() => setSaveToast(null), 3000);
  };

  // Sub-editor states inside visual mode (so original layout stays 100% intact until clicked)
  const [editingHeroBox, setEditingHeroBox] = useState(false);

  // Hero Extra Item Modal State (add images, videos, text, or buttons directly inside the Hero section)
  const [showHeroExtraModal, setShowHeroExtraModal] = useState(false);
  const [editingHeroItemId, setEditingHeroItemId] = useState<string | null>(null);
  const [heroItemTitle, setHeroItemTitle] = useState('');
  const [heroItemSubtitle, setHeroItemSubtitle] = useState('');
  const [heroItemBadge, setHeroItemBadge] = useState('');
  const [heroItemImageUrl, setHeroItemImageUrl] = useState('');
  const [heroItemVideoUrl, setHeroItemVideoUrl] = useState('');
  const [heroItemButtonText, setHeroItemButtonText] = useState('');
  const [heroItemTargetView, setHeroItemTargetView] = useState<AppView>('courses');
  const [heroItemPlacement, setHeroItemPlacement] = useState<'left_card' | 'right_column' | 'bottom_full'>('left_card');

  // Add / Edit Custom Media Block Modal (Text + Image + Video anywhere)
  const [showAddBlockModal, setShowAddBlockModal] = useState(false);
  const [insertPositionIndex, setInsertPositionIndex] = useState<number | null>(null);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockSubtitle, setNewBlockSubtitle] = useState('');
  const [newBlockBadge, setNewBlockBadge] = useState('');
  const [newBlockImageUrl, setNewBlockImageUrl] = useState('');
  const [newBlockVideoUrl, setNewBlockVideoUrl] = useState('');
  const [newBlockButtonText, setNewBlockButtonText] = useState('');
  const [newBlockTargetView, setNewBlockTargetView] = useState<AppView>('courses');
  const [newBlockTheme, setNewBlockTheme] = useState<'indigo' | 'emerald' | 'amber' | 'rose' | 'slate'>('indigo');

  // Khaled Sakr Style Courses Carousel & Expandable Details State
  const coursesCarouselRef = useRef<HTMLDivElement>(null);
  const [canScrollCarouselPrev, setCanScrollCarouselPrev] = useState(false);
  const [canScrollCarouselNext, setCanScrollCarouselNext] = useState(true);

  const checkCarouselScroll = () => {
    const el = coursesCarouselRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const maxScroll = scrollWidth - clientWidth;
    const absScroll = Math.abs(scrollLeft);
    setCanScrollCarouselPrev(absScroll > 20);
    setCanScrollCarouselNext(absScroll < maxScroll - 20);
  };

  const handleScrollCarousel = (direction: 'prev' | 'next') => {
    const el = coursesCarouselRef.current;
    if (!el) return;
    const cardEl = (el.querySelector<HTMLElement>('[data-course-carousel-card]') || el.firstElementChild) as HTMLElement | null;
    const cardWidth = cardEl ? cardEl.getBoundingClientRect().width : 0;
    const step =
      cardWidth > 0
        ? cardWidth + 16
        : el.clientWidth >= 1100
        ? (el.clientWidth - 32) / 3 + 16
        : el.clientWidth >= 768
        ? (el.clientWidth - 16) / 2 + 16
        : Math.min(el.clientWidth * 0.82, 420) + 16;
    // In RTL, moving forward in list (next) scrolls towards the negative in Chrome/Firefox or positive
    // Using scrollBy with sign detection
    const isRtl = document.dir === 'rtl' || document.documentElement.dir === 'rtl';
    const sign = direction === 'next' ? (isRtl ? -1 : 1) : (isRtl ? 1 : -1);
    el.scrollBy({ left: sign * step, behavior: 'smooth' });
    setTimeout(checkCarouselScroll, 350);
  };

  useEffect(() => {
    setDraftSettings(platformSettings);
  }, [platformSettings]);

  const activeSettings = isVisualEditMode ? draftSettings : platformSettings;

  const customBlocks: CustomHomeBlock[] = activeSettings.customHomeBlocks || [];
  const heroExtraItems: HeroExtraItem[] = activeSettings.heroExtraItems || [];

  const commitHeroSettings = (nextSettings: PlatformSettings) => {
    setDraftSettings(nextSettings);
    onSaveVisualSettings?.(nextSettings);
  };

  const handleOpenAddHeroItem = (defaultPlacement: 'left_card' | 'right_column' | 'bottom_full' = 'left_card') => {
    setEditingHeroItemId(null);
    setHeroItemTitle('');
    setHeroItemSubtitle('');
    setHeroItemBadge('');
    setHeroItemImageUrl('');
    setHeroItemVideoUrl('');
    setHeroItemButtonText('');
    setHeroItemTargetView('courses');
    setHeroItemPlacement(defaultPlacement);
    setShowHeroExtraModal(true);
  };

  const handleOpenEditHeroItem = (item: HeroExtraItem) => {
    setEditingHeroItemId(item.id);
    setHeroItemTitle(item.title || '');
    setHeroItemSubtitle(item.subtitle || '');
    setHeroItemBadge(item.badge || '');
    setHeroItemImageUrl(item.imageUrl || '');
    setHeroItemVideoUrl(item.videoUrl || '');
    setHeroItemButtonText(item.buttonText || '');
    setHeroItemTargetView(item.buttonTargetView || 'courses');
    setHeroItemPlacement(item.placement || 'left_card');
    setShowHeroExtraModal(true);
  };

  const handleSaveHeroExtraItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!heroItemTitle.trim() && !heroItemSubtitle.trim() && !heroItemImageUrl.trim() && !heroItemVideoUrl.trim()) {
      return;
    }

    const updatedItems: HeroExtraItem[] = editingHeroItemId
      ? heroExtraItems.map((it) =>
          it.id === editingHeroItemId
            ? {
                ...it,
                title: heroItemTitle.trim() || undefined,
                subtitle: heroItemSubtitle.trim() || undefined,
                badge: heroItemBadge.trim() || undefined,
                imageUrl: heroItemImageUrl.trim() || undefined,
                videoUrl: heroItemVideoUrl.trim() || undefined,
                buttonText: heroItemButtonText.trim() || undefined,
                buttonTargetView: heroItemTargetView,
                placement: heroItemPlacement,
              }
            : it
        )
      : [
          ...heroExtraItems,
          {
            id: `hero_item_${Date.now()}`,
            title: heroItemTitle.trim() || undefined,
            subtitle: heroItemSubtitle.trim() || undefined,
            badge: heroItemBadge.trim() || undefined,
            imageUrl: heroItemImageUrl.trim() || undefined,
            videoUrl: heroItemVideoUrl.trim() || undefined,
            buttonText: heroItemButtonText.trim() || undefined,
            buttonTargetView: heroItemTargetView,
            placement: heroItemPlacement,
          },
        ];

    const nextSettings: PlatformSettings = {
      ...draftSettings,
      heroExtraItems: updatedItems,
    };
    commitHeroSettings(nextSettings);
    setShowHeroExtraModal(false);
    setEditingHeroItemId(null);
    setSaveToast('✅ تم حفظ العنصر / الصورة داخل المنطقة الترحيبية بنجاح!');
    setTimeout(() => setSaveToast(null), 3500);
  };

  const handleDeleteHeroExtraItem = (itemId: string) => {
    const nextSettings: PlatformSettings = {
      ...draftSettings,
      heroExtraItems: heroExtraItems.filter((it) => it.id !== itemId),
    };
    commitHeroSettings(nextSettings);
  };

  const renderHeroExtraItemCard = (item: HeroExtraItem) => (
    <div
      key={item.id}
      className="rounded-3xl bg-white/10 backdrop-blur-md border border-white/20 p-4 sm:p-5 space-y-3 shadow-xl relative overflow-hidden dark:bg-[#F3F4F6]/90 dark:border-neutral-200"
    >
      {isVisualEditMode && (
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/15 dark:border-neutral-200">
          <span className="text-[10px] font-black text-amber-300 dark:text-amber-600 flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            <span>عنصر مضاف في هذه المنطقة</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenEditHeroItem(item)}
              className="px-2.5 py-1 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-white text-[10px] font-black flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              <span>تعديل ✏️</span>
            </button>
            <button
              type="button"
              onClick={() => handleDeleteHeroExtraItem(item.id)}
              className="px-2.5 py-1 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-white text-[10px] font-black flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>حذف</span>
            </button>
          </div>
        </div>
      )}

      {(item.badge || item.title || item.subtitle) && (
        <div className="space-y-1.5">
          {item.badge && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-700 dark:border-amber-500/30 text-[10px] font-black">
              {item.badge}
            </span>
          )}
          {item.title && <h3 className="text-base sm:text-lg font-black text-white dark:text-[#151515]">{item.title}</h3>}
          {item.subtitle && <p className="text-xs sm:text-sm text-slate-200 dark:text-neutral-600 whitespace-pre-line leading-relaxed">{item.subtitle}</p>}
        </div>
      )}

      {item.imageUrl && (
        <div className="rounded-2xl overflow-hidden border border-white/15 bg-slate-950/50 max-h-80 flex items-center justify-center">
          <img
            src={item.imageUrl}
            alt={item.title || 'صورة مضافة'}
            className="w-full max-h-80 object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
      )}

      {item.videoUrl && (
        <div className="rounded-2xl overflow-hidden border border-slate-700 bg-black shadow-lg">
          <Suspense fallback={<div className="aspect-video w-full flex items-center justify-center bg-slate-950 text-white text-xs font-bold">جاري تحميل المشغل...</div>}>
            <SecureVideoPlayer
              video={{
                id: `hero_extra_vid_${item.id}`,
                title: item.title || 'فيديو المنطقة الترحيبية',
                url: item.videoUrl,
                sourceType: item.videoUrl.startsWith('vcdn:') ? 'vcdn' : 'url',
                duration: '',
                order: 1,
              }}
              currentUser={currentUser}
            />
          </Suspense>
        </div>
      )}

      {item.buttonText && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => !isVisualEditMode && onNavigate(item.buttonTargetView || 'courses')}
            className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md"
          >
            <span>{item.buttonText}</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );

  // Build ordered sections list (combining default sections + any custom blocks)
  const buildSectionsList = (): HomeSectionConfig[] => {
    const base =
      activeSettings.homeSections && activeSettings.homeSections.length > 0
        ? activeSettings.homeSections.filter((s) => s.id !== 'custom_blocks' && s.id !== 'teachers' && s.id !== 'competitions' && s.id !== 'stats')
        : [...DEFAULT_HOME_SECTIONS];

    // Ensure all customBlocks are represented in the sections ordering list
    const existingIds = new Set(base.map((s) => s.id));
    const missingBlockSections: HomeSectionConfig[] = customBlocks
      .filter((b) => !existingIds.has(b.id))
      .map((b) => ({
        id: b.id,
        label: `قسم مضاف: ${b.title || 'نص / صورة / فيديو'}`,
        visible: true,
      }));

    if (missingBlockSections.length === 0) return base;
    // Insert right after hero by default if not positioned yet
    const heroIdx = base.findIndex((s) => s.id === 'hero');
    if (heroIdx !== -1) {
      const copy = [...base];
      copy.splice(heroIdx + 1, 0, ...missingBlockSections);
      return copy;
    }
    return [...base, ...missingBlockSections];
  };

  const sectionsList = buildSectionsList();

  const handleMoveSection = (index: number, direction: 'up' | 'down') => {
    const list = [...sectionsList];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    setDraftSettings({ ...draftSettings, homeSections: list });
  };

  const handleToggleSectionVisibility = (id: string) => {
    const list = sectionsList.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s));
    setDraftSettings({ ...draftSettings, homeSections: list });
  };

  const handleOpenAddModalAtPosition = (indexAfter: number) => {
    setEditingBlockId(null);
    setInsertPositionIndex(indexAfter);
    setNewBlockTitle('');
    setNewBlockSubtitle('');
    setNewBlockBadge('');
    setNewBlockImageUrl('');
    setNewBlockVideoUrl('');
    setNewBlockButtonText('');
    setNewBlockTargetView('courses');
    setNewBlockTheme('indigo');
    setShowAddBlockModal(true);
  };

  const handleOpenEditBlockModal = (block: CustomHomeBlock) => {
    setEditingBlockId(block.id);
    setNewBlockTitle(block.title || '');
    setNewBlockSubtitle(block.subtitle || '');
    setNewBlockBadge(block.badge || '');
    setNewBlockImageUrl(block.imageUrl || '');
    setNewBlockVideoUrl(block.videoUrl || '');
    setNewBlockButtonText(block.buttonText || '');
    setNewBlockTargetView(block.buttonTargetView || 'courses');
    setNewBlockTheme(block.themeColor || 'indigo');
    setShowAddBlockModal(true);
  };

  const handleSaveCustomBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBlockTitle.trim() && !newBlockSubtitle.trim() && !newBlockImageUrl.trim() && !newBlockVideoUrl.trim()) {
      return;
    }

    if (editingBlockId) {
      const updatedBlocks = customBlocks.map((b) =>
        b.id === editingBlockId
          ? {
              ...b,
              title: newBlockTitle.trim(),
              subtitle: newBlockSubtitle.trim(),
              badge: newBlockBadge.trim(),
              imageUrl: newBlockImageUrl.trim() || undefined,
              videoUrl: newBlockVideoUrl.trim() || undefined,
              buttonText: newBlockButtonText.trim() || undefined,
              buttonTargetView: newBlockTargetView,
              themeColor: newBlockTheme,
            }
          : b
      );
      const updatedSections = sectionsList.map((s) =>
        s.id === editingBlockId
          ? { ...s, label: `قسم مضاف: ${newBlockTitle.trim() || 'صورة / فيديو / نص'}` }
          : s
      );
      setDraftSettings({
        ...draftSettings,
        customHomeBlocks: updatedBlocks,
        homeSections: updatedSections,
      });
    } else {
      const newId = `block_${Date.now()}`;
      const newBlock: CustomHomeBlock = {
        id: newId,
        title: newBlockTitle.trim(),
        subtitle: newBlockSubtitle.trim(),
        badge: newBlockBadge.trim() || undefined,
        imageUrl: newBlockImageUrl.trim() || undefined,
        videoUrl: newBlockVideoUrl.trim() || undefined,
        buttonText: newBlockButtonText.trim() || undefined,
        buttonTargetView: newBlockTargetView,
        themeColor: newBlockTheme,
      };
      const updatedBlocks = [...customBlocks, newBlock];
      const newSectionItem: HomeSectionConfig = {
        id: newId,
        label: `قسم مضاف: ${newBlock.title || 'صورة / فيديو / نص'}`,
        visible: true,
      };
      const nextSections = [...sectionsList];
      if (insertPositionIndex !== null && insertPositionIndex >= 0 && insertPositionIndex <= nextSections.length) {
        nextSections.splice(insertPositionIndex, 0, newSectionItem);
      } else {
        nextSections.push(newSectionItem);
      }
      const nextSettings = {
        ...draftSettings,
        customHomeBlocks: updatedBlocks,
        homeSections: nextSections,
      };
      setDraftSettings(nextSettings);
      onSaveVisualSettings?.(nextSettings);
      setSaveToast('✅ تم إضافة القسم وحفظه في الصفحة الرئيسية بنجاح!');
      setTimeout(() => setSaveToast(null), 3500);
    }

    setShowAddBlockModal(false);
    setEditingBlockId(null);
    setInsertPositionIndex(null);
  };

  const handleDeleteCustomBlock = (blockId: string) => {
    setDraftSettings({
      ...draftSettings,
      customHomeBlocks: customBlocks.filter((b) => b.id !== blockId),
      homeSections: sectionsList.filter((s) => s.id !== blockId),
    });
  };

  const handleSaveAllChanges = () => {
    onSaveVisualSettings?.(draftSettings);
    setEditingHeroBox(false);
    setSaveToast('✅ تم حفظ جميع التعديلات بنجاح ونشرها لجميع الطلاب على المنصة!');
    setTimeout(() => setSaveToast(null), 4000);
  };

  const publishedCourses = courses.filter((c) => c.isPublished);

  const isCourseEnrolled = (courseId: string) => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin' || currentUser.role === 'teacher') return true;
    const localIds = getStudentEnrolledCourses(currentUser.id);
    return Boolean(
      (currentUser.enrolledCourseIds && currentUser.enrolledCourseIds.includes(courseId)) ||
      localIds.includes(courseId)
    );
  };

  const statsList = activeSettings.customStats && activeSettings.customStats.length === 4
    ? activeSettings.customStats
    : [
        { label: 'الكورسات التعليمية والاختبارات', value: `${publishedCourses.length}` },
        { label: 'الامتحانات المتاحة بالكورسات', value: `${publishedCourses.reduce((acc, c) => acc + ((c.exams?.length || 0) || (c.examsCount || 0)), 0)}` },
        { label: 'الحصص والدروس المسجلة', value: `${publishedCourses.reduce((acc, c) => acc + ((c.lessons?.length || 0) || (c.lessonsCount || 0)), 0)}` },
        { label: 'متابعة وتقييم فوري بالدرجات', value: '100%' },
      ];

  const featuresList = activeSettings.customFeatures && activeSettings.customFeatures.length === 3
    ? activeSettings.customFeatures
    : [
        {
          title: 'نظام القفل المتسلسل للامتحانات',
          desc: 'لا يمكن للطالب الانتقال إلى امتحان الحصة الجديدة إلا بعد اجتياز الامتحان السابق بنسبة النجاح المحددة، مما يضمن إتقان كل درس.',
        },
        {
          title: 'تأمين الكورسات بأكواد تفعيل خاصة',
          desc: 'كل كورس محمي بكود تفعيل فريد يحصل عليه الطالب من المشرف عند الاشتراك، لفتح محتوى الكورس والامتحانات المرتبطة به.',
        },
        {
          title: 'تصحيح فوري + مراجعة المقالي بالصور',
          desc: 'تصحيح إلكتروني فوري لأسئلة الاختيار من متعدد، مع إمكانية كتابة أو تصوير الإجابات المقالية ليقوم المعلم بتصحيحها وإرسال نموذج الإجابة.',
        },
      ];

  // Render an "Add Section Here" button between sections when in visual edit mode
  const renderInsertHereButton = (positionIdx: number) => {
    if (!isVisualEditMode) return null;
    return (
      <div className="flex items-center justify-center my-2">
        <button
          type="button"
          onClick={() => handleOpenAddModalAtPosition(positionIdx)}
          className="px-5 py-2.5 rounded-2xl bg-[#E31B23]/90 hover:bg-[#B5121B] text-white font-black text-xs flex items-center gap-2 shadow-md border border-[#E31B23]/40 cursor-pointer transition-all hover:scale-105"
        >
          <Plus className="w-4 h-4 text-amber-300" />
          <span>+ أضف هنا في هذا الجزء (نص / صورة / فيديو) 🖼️🎬📝</span>
        </button>
      </div>
    );
  };

  // Render a custom block (Text + Image + Video) anywhere in the page
  const renderCustomMediaBlock = (block: CustomHomeBlock) => {
    const themeClasses =
      block.themeColor === 'emerald'
        ? 'from-emerald-950 via-emerald-900 to-slate-900 border-emerald-500/30 text-white'
        : block.themeColor === 'amber'
        ? 'from-amber-950 via-amber-950 to-slate-900 border-amber-500/30 text-white'
        : block.themeColor === 'rose'
        ? 'from-[#151515] via-[#0D0D0F] to-slate-900 border-[#E31B23]/30 text-white'
        : block.themeColor === 'slate'
        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white'
        : 'from-[#151515] via-[#0D0D0F] to-slate-900 border-[#E31B23]/30 text-white';

    const isLight = block.themeColor === 'slate';

    return (
      <section
        className={`rounded-[40px] ${
          isLight ? themeClasses : `bg-gradient-to-br ${themeClasses}`
        } p-6 sm:p-10 border shadow-xl space-y-6 relative overflow-hidden`}
      >
        {isVisualEditMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/15">
            <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>قسم مخصص (نصوص / صور / فيديوهات)</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenEditBlockModal(block)}
                className="px-3.5 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>تعديل المحتوى أو الصورة أو الفيديو ✏️</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteCustomBlock(block.id)}
                className="px-3.5 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف هذا القسم نهائياً</span>
              </button>
            </div>
          </div>
        )}

        {/* Text Header */}
        {(block.badge || block.title || block.subtitle) && (
          <div className="space-y-3 max-w-4xl">
            {block.badge && (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-400/20 text-amber-400 border border-amber-400/30 text-xs font-black">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{block.badge}</span>
              </span>
            )}
            {block.title && (
              <h2 className={`text-2xl sm:text-3xl font-black leading-tight ${isLight ? 'text-slate-900 dark:text-white' : 'text-white'}`}>
                {block.title}
              </h2>
            )}
            {block.subtitle && (
              <p className={`text-sm sm:text-base leading-relaxed whitespace-pre-line ${isLight ? 'text-slate-600 dark:text-slate-300' : 'text-slate-200'}`}>
                {block.subtitle}
              </p>
            )}
          </div>
        )}

        {/* Image Display if present */}
        {block.imageUrl && (
          <div className="rounded-3xl overflow-hidden border border-white/15 bg-slate-950/40 max-h-[540px] flex items-center justify-center shadow-lg">
            <img
              src={block.imageUrl}
              alt={block.title || 'صورة توضيحية'}
              className="w-full max-h-[540px] object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
        )}

        {/* Video Display if present (plays in platform's SecureVideoPlayer!) */}
        {block.videoUrl && (
          <div className="rounded-3xl overflow-hidden border border-slate-700 bg-black shadow-2xl">
            <Suspense fallback={<div className="aspect-video w-full flex items-center justify-center bg-slate-950 text-white text-xs font-bold">جاري تحميل المشغل...</div>}>
              <SecureVideoPlayer
                video={{
                  id: `home_vid_${block.id}`,
                  title: block.title || 'فيديو الصفحة الرئيسية',
                  url: block.videoUrl,
                  sourceType: block.videoUrl.startsWith('vcdn:') ? 'vcdn' : 'url',
                  duration: '',
                  order: 1,
                }}
                currentUser={currentUser}
              />
            </Suspense>
          </div>
        )}

        {/* Optional CTA Button */}
        {block.buttonText && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => !isVisualEditMode && onNavigate(block.buttonTargetView || 'courses')}
              className="px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-400/20 transition-all"
            >
              <span>{block.buttonText}</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>
    );
  };

  const renderSection = (sectionConfig: HomeSectionConfig, sectionIndex: number) => {
    if (!sectionConfig.visible && !isVisualEditMode) return null;

    const wrapperClass = isVisualEditMode
      ? `relative rounded-[44px] border-2 transition-all p-2 sm:p-4 ${
          sectionConfig.visible
            ? 'border-[#E31B23]/50 bg-[#0D0D0F]/5'
            : 'border-[#E31B23]/60 bg-[#0D0D0F]/10 opacity-60'
        }`
      : '';

    const renderAdminControls = () => {
      if (!isVisualEditMode) return null;
      const isCustom = sectionConfig.id.startsWith('block_');
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-2xl border border-slate-700 shadow-md z-30">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-lg bg-[#E31B23] text-[11px] font-black">
              ترتيب #{sectionIndex + 1}
            </span>
            <span className="text-xs sm:text-sm font-black text-amber-300">{sectionConfig.label}</span>
            {!sectionConfig.visible && (
              <span className="px-2 py-0.5 rounded-md bg-[#E31B23] text-white text-[10px] font-black">
                مخفي عن الطلاب
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {sectionConfig.id === 'hero' && (
              <button
                type="button"
                onClick={() => setEditingHeroBox(!editingHeroBox)}
                className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1 cursor-pointer transition-all"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editingHeroBox ? 'إغلاق تعديل الواجهة' : 'تعديل نصوص وصورة الواجهة ✏️'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleMoveSection(sectionIndex, 'up')}
              disabled={sectionIndex === 0}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer transition-all"
              title="تحريك القسم لأعلى"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleMoveSection(sectionIndex, 'down')}
              disabled={sectionIndex === sectionsList.length - 1}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer transition-all"
              title="تحريك القسم لأسفل"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
            {isCustom ? (
              <button
                type="button"
                onClick={() => handleDeleteCustomBlock(sectionConfig.id)}
                className="px-3 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف القسم</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleToggleSectionVisibility(sectionConfig.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                  sectionConfig.visible
                    ? 'bg-[#E31B23] hover:bg-[#B5121B] text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {sectionConfig.visible ? (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>إخفاء / حذف القسم</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>إظهار القسم للطلاب</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      );
    };

    // Check if this section is a custom block
    if (sectionConfig.id.startsWith('block_')) {
      const foundBlock = customBlocks.find((b) => b.id === sectionConfig.id);
      if (!foundBlock) return null;
      return (
        <ScrollRevealItem key={sectionConfig.id} disabled={isVisualEditMode} className={wrapperClass}>
          {renderAdminControls()}
          {renderCustomMediaBlock(foundBlock)}
        </ScrollRevealItem>
      );
    }

    switch (sectionConfig.id) {
      case 'hero':
        return (
          <div key="hero" className={wrapperClass}>
            {renderAdminControls()}

            {/* Optional collapsible editor drawer when Admin clicks "تعديل نصوص وصورة الواجهة" */}
            {isVisualEditMode && editingHeroBox && (
              <div className="mb-4 p-5 rounded-3xl bg-slate-900 text-white border-2 border-amber-400/60 space-y-4 shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h4 className="text-sm font-black text-amber-300">تعديل بيانات الواجهة الترحيبية وإضافة صور في البطاقة</h4>
                  <button
                    type="button"
                    onClick={() => setEditingHeroBox(false)}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    إغلاق ✕
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">الشريط الإعلاني العلوي:</label>
                    <input
                      type="text"
                      value={draftSettings.announcementText ?? ''}
                      onChange={(e) => setDraftSettings({ ...draftSettings, announcementText: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-amber-300 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">العنوان الرئيسي الكبير:</label>
                    <input
                      type="text"
                      value={draftSettings.heroTitle ?? ''}
                      onChange={(e) => setDraftSettings({ ...draftSettings, heroTitle: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-black"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block font-bold text-slate-300 mb-1">الوصف الفرعي تحت العنوان:</label>
                    <textarea
                      rows={2}
                      value={draftSettings.heroSubtitle ?? ''}
                      onChange={(e) => setDraftSettings({ ...draftSettings, heroSubtitle: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">اسم المشرف العام (في البطاقة الجانبية):</label>
                    <input
                      type="text"
                      value={draftSettings.supervisorName ?? ''}
                      onChange={(e) => setDraftSettings({ ...draftSettings, supervisorName: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-black"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">لقب المشرف العام:</label>
                    <input
                      type="text"
                      value={draftSettings.supervisorTitle ?? ''}
                      onChange={(e) => setDraftSettings({ ...draftSettings, supervisorTitle: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-300"
                    />
                  </div>

                  {/* Supervisor Avatar Image Upload */}
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">صورة المشرف / الأيقونة في البطاقة الجانبية:</label>
                    <div className="flex items-center gap-2">
                      <label className="px-3.5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs cursor-pointer flex items-center gap-1.5 shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>رفع صورة للمشرف 🖼️</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              compressImageFile(file, 800, 0.8).then((img) => {
                                if (img) commitHeroSettings({ ...draftSettings, supervisorImage: img });
                              });
                            }
                          }}
                        />
                      </label>
                      {draftSettings.supervisorImage && (
                        <button
                          type="button"
                          onClick={() => commitHeroSettings({ ...draftSettings, supervisorImage: '' })}
                          className="px-2.5 py-1.5 rounded-xl bg-[#E31B23] text-white text-[10px] font-bold cursor-pointer"
                        >
                          إزالة الصورة ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Additional Side Card Featured Image */}
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">إضافة صورة بارزة داخل البطاقة الجانبية:</label>
                    <div className="flex items-center gap-2">
                      <label className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer flex items-center gap-1.5 shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>رفع صورة داخل البطاقة 🖼️</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              compressImageFile(file, 1000, 0.8).then((img) => {
                                if (img) commitHeroSettings({ ...draftSettings, heroSideImage: img });
                              });
                            }
                          }}
                        />
                      </label>
                      {draftSettings.heroSideImage && (
                        <button
                          type="button"
                          onClick={() => commitHeroSettings({ ...draftSettings, heroSideImage: '' })}
                          className="px-2.5 py-1.5 rounded-xl bg-[#E31B23] text-white text-[10px] font-bold cursor-pointer"
                        >
                          حذف الصورة ✕
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block font-bold text-slate-300 mb-1">صورة خلفية الواجهة الرئيسية:</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={draftSettings.heroBannerImage ?? ''}
                        onChange={(e) => setDraftSettings({ ...draftSettings, heroBannerImage: e.target.value })}
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-[11px]"
                      />
                      <label className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs cursor-pointer flex items-center gap-1.5 shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>رفع صورة من جهازك</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              compressImageFile(file, 1200, 0.75).then((img) => {
                                if (img) commitHeroSettings({ ...draftSettings, heroBannerImage: img });
                              });
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      commitHeroSettings(draftSettings);
                      setEditingHeroBox(false);
                      setSaveToast('✅ تم حفظ تعديلات المنطقة الترحيبية بنجاح!');
                      setTimeout(() => setSaveToast(null), 3500);
                    }}
                    className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ التعديلات الآن ✅</span>
                  </button>
                </div>
              </div>
            )}

            {/* ANNOUNCEMENT BANNER + HERO BANNER CARD + 4-COLUMN HIGHLIGHTS STRIP */}
            <ScrollRevealItem delayIndex={1} disabled={isVisualEditMode}>
              <div className="space-y-8">
                {activeSettings.announcementText && activeSettings.announcementText.trim() !== '' && (
                  <div className="flex items-center gap-3 rounded-2xl border border-[#E31B23]/25 bg-[#E31B23]/5 px-4 py-3 text-xs font-semibold text-[#151515] dark:border-[#E31B23]/40 dark:bg-[#E31B23]/10 dark:text-neutral-200 sm:text-sm">
                    <Megaphone className="h-4 w-4 shrink-0 text-[#E31B23]" />
                    <span>{activeSettings.announcementText}</span>
                  </div>
                )}

                <section className="relative overflow-hidden rounded-2xl border border-[#27272A] bg-gradient-to-br from-[#151515] via-[#16161A] to-[#0D0D0F] px-6 pt-8 pb-6 text-white transition-colors dark:border-[#E4E4E7] dark:from-[#FFFFFF] dark:via-[#F3F4F6] dark:to-[#F3F4F6] dark:text-[#151515] sm:px-8 sm:pt-10 sm:pb-8 lg:px-10">
                  <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[1fr_auto]">
                    <div className="min-w-0 space-y-4 text-center md:text-right">
                      <h1 className="flex justify-center md:justify-start">
                        <img
                          src="/assets/media/motafalsifa_wordmark.webp"
                          alt={activeSettings.heroTitle || 'منصة المتفلسفة'}
                          width={900}
                          height={305}
                          fetchPriority="high"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-auto w-full max-w-[300px] select-none object-contain sm:max-w-[400px] lg:max-w-[460px]"
                        />
                      </h1>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-2 md:justify-start">
                        <button
                          type="button"
                          onClick={() => !isVisualEditMode && onNavigate('courses')}
                          className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#E31B23] px-5 text-xs font-bold text-white transition-colors hover:bg-[#B5121B] sm:text-sm"
                        >
                          <span>استعراض الكورسات والدروس</span>
                          <ArrowLeft className="h-4 w-4" />
                        </button>
                        {currentUser ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (isVisualEditMode) return;
                              if (currentUser.role === 'admin') onNavigate('admin');
                              else if (currentUser.role === 'teacher') onNavigate('teacher_dashboard');
                              else if (currentUser.role === 'parent') onNavigate('parent_portal');
                              else onNavigate('student_dashboard');
                            }}
                            className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#FFFFFF] bg-[#FFFFFF] px-5 text-xs font-bold text-[#151515] transition-colors hover:bg-[#F3F4F6] dark:border-[#151515] dark:bg-[#151515] dark:text-[#FFFFFF] dark:hover:bg-[#27272A] sm:text-sm"
                          >
                            <span>الانتقال إلى لوحة الحساب</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => !isVisualEditMode && onOpenAuth('signup')}
                              className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#FFFFFF] bg-[#FFFFFF] px-5 text-xs font-bold text-[#151515] transition-colors hover:bg-[#F3F4F6] dark:border-[#151515] dark:bg-[#151515] dark:text-[#FFFFFF] dark:hover:bg-[#27272A] sm:text-sm"
                            >
                              <span>إنشاء حساب جديد</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => !isVisualEditMode && onOpenAuth('login')}
                              className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl border border-white/25 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20 dark:border-[#E4E4E7] dark:bg-[#FFFFFF] dark:text-[#151515] dark:hover:border-[#E31B23] sm:text-sm"
                            >
                              <span>تسجيل الدخول</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => !isVisualEditMode && onOpenAuth('parent')}
                              className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap px-3 text-xs font-bold text-white/85 underline-offset-4 hover:text-[#E31B23] hover:underline dark:text-[#151515] dark:hover:text-[#E31B23] sm:text-sm"
                            >
                              <span className="bg-[#e80909] rounded-[21px] mr-[2px] pt-[7px] pb-[7px] pl-[20px] pr-[13px] mb-[2px] mt-[1px] ml-[-2px] text-[#ffffff] text-[19px] font-['Courier_New']">متابعة ولي الأمر</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Transparent brand mark without a surrounding card or backdrop */}
                    <div className="relative mx-auto flex h-56 w-64 shrink-0 items-center justify-center sm:h-64 sm:w-72 lg:h-72 lg:w-[300px]">
                      <img
                        src="/logo.png"
                        alt="شعار منصة المتفلسفة الرسمي"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain transition-transform duration-300 hover:scale-[1.03]"
                      />
                    </div>
                  </div>

                  {/* Optional Extra Items if Admin added any */}
                  {heroExtraItems.length > 0 && (
                    <div className="mt-6 space-y-4 border-t border-white/10 pt-6 dark:border-neutral-200">
                      {heroExtraItems.map((it) => renderHeroExtraItemCard(it))}
                    </div>
                  )}
                </section>
              </div>
            </ScrollRevealItem>
          </div>
        );

      case 'stats':
        return null;

      case 'teachers':
        return null;

      case 'courses':
        return (
          <div key="courses" className={wrapperClass}>
            {renderAdminControls()}
            <section id="courses" className="space-y-6">
              {/* Header with Title and Swiper Navigation Controls */}
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-4 dark:border-neutral-800">
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-[#151515] dark:text-white sm:text-3xl">
                    {activeSettings.coursesSectionTitle || 'الكورسات والمحاضرات المتاحة'}
                  </h2>
                </div>

                {/* Swiper Prev/Next Arrows */}
                <div className="flex items-center gap-2">

                  {/* Swiper Button Prev (Right in RTL) */}
                  <button
                    type="button"
                    onClick={() => handleScrollCarousel('prev')}
                    disabled={!canScrollCarouselPrev}
                    aria-label="السابق"
                    className={`h-10 w-10 shrink-0 rounded-xl border flex items-center justify-center transition-all ${
                      !canScrollCarouselPrev
                        ? 'border-[#E31B23]/40 bg-[#E31B23]/40 text-white/60 opacity-50 cursor-not-allowed'
                        : 'border-[#E31B23] bg-[#E31B23] text-white hover:bg-[#B5121B] hover:border-[#B5121B] cursor-pointer shadow-sm'
                    }`}
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>

                  {/* Swiper Button Next (Left in RTL) */}
                  <button
                    type="button"
                    onClick={() => handleScrollCarousel('next')}
                    disabled={!canScrollCarouselNext}
                    aria-label="التالي"
                    className={`h-10 w-10 shrink-0 rounded-xl border flex items-center justify-center transition-all ${
                      !canScrollCarouselNext
                        ? 'border-[#E31B23]/40 bg-[#E31B23]/40 text-white/60 opacity-50 cursor-not-allowed'
                        : 'border-[#E31B23] bg-[#E31B23] text-white hover:bg-[#B5121B] hover:border-[#B5121B] cursor-pointer shadow-sm'
                    }`}
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Swiper Track Container */}
              <div className="relative">
                <style>{`
                  .israa-carousel-container {
                    display: flex !important;
                    overflow-x: auto !important;
                    gap: 16px !important;
                    scroll-snap-type: x mandatory !important;
                    scrollbar-width: none !important;
                    -ms-overflow-style: none !important;
                  }
                  .israa-carousel-container::-webkit-scrollbar {
                    display: none !important;
                    width: 0 !important;
                    height: 0 !important;
                  }
                  .israa-carousel-card {
                    flex-shrink: 0 !important;
                    width: 82vw !important;
                    max-width: 420px !important;
                    scroll-snap-align: start !important;
                  }
                  @media (min-width: 768px) {
                    .israa-carousel-card {
                      width: calc(50% - 8px) !important;
                      max-width: none !important;
                    }
                  }
                  @media (min-width: 1100px) {
                    .israa-carousel-card {
                      width: calc(33.333% - 11px) !important;
                      max-width: none !important;
                    }
                  }
                `}</style>
                {/* Horizontal Scroll Track */}
                <div
                  ref={coursesCarouselRef}
                  onScroll={checkCarouselScroll}
                  className="israa-carousel-container flex gap-4 overflow-x-auto pb-6 pt-4 px-1 snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
                >
                  {publishedCourses.map((course, idx) => {
                    const enrolled = isCourseEnrolled(course.id);
                    const totalLessonsCount = (course.lessons?.length || 0) || (course.lessonsCount || 0);
                    const computedVideosCount =
                      course.lessons?.reduce((sum, l) => sum + (l.videos?.length || 0), 0) || 0;
                    const totalVideosCount = computedVideosCount || (course.videosCount || 0);
                    const computedFilesCount =
                      course.lessons?.reduce((sum, l) => sum + (l.pdfs?.length || 0), 0) || 0;
                    const totalFilesCount = computedFilesCount || (course.pdfsCount || 0);
                    const computedExamsCount =
                      (course.exams?.length || 0) +
                      (course.lessons?.reduce((sum, l) => sum + (l.exams?.length || 0), 0) || 0);
                    const totalExamsCount = computedExamsCount || (course.examsCount || 0);
                    const hasDiscount =
                      typeof course.originalPrice === 'number' &&
                      course.originalPrice > course.price &&
                      course.originalPrice > 0;
                    const discountPercent = hasDiscount
                      ? course.discountPercentage && course.discountPercentage > 0
                        ? Math.round(course.discountPercentage)
                        : Math.round(((course.originalPrice! - course.price) / course.originalPrice!) * 100)
                      : 0;

                    const cleanId = encodeURIComponent(toCleanUrlId(course.id));
                    const courseStandaloneUrl = `/course/${cleanId}`;
                    const courseEnrollUrl = `/course/${cleanId}?tab=enroll`;

                    return (
                      <CoursePostcardFrame
                        key={course.id}
                        carouselCard
                        className="israa-carousel-card shrink-0 snap-start h-auto w-[82vw] max-w-[420px] md:w-[calc(50%-8px)] md:max-w-none min-[1100px]:w-[calc(33.333%-11px)]"
                      >
                        <div className="relative z-10 p-1">
                          {/* Course Cover Link */}
                          <a
                            href={courseStandaloneUrl}
                            onClick={(e) => {
                              if (isVisualEditMode) {
                                e.preventDefault();
                                return;
                              }
                              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                e.preventDefault();
                                onSelectCourse(course, 'lessons');
                              }
                            }}
                            className="block relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-[#FFFFFF]/35 bg-[#151515] shadow-md cursor-pointer group/cover"
                          >
                            <img
                              src={course.coverImage || courseCoverFallback}
                              alt={`كورس ${course.title} - ${course.schoolYear}`}
                              className="h-full w-full object-cover opacity-90 transition-transform duration-500 group-hover/cover:scale-105"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              onError={(e) => {
                                const target = e.target as HTMLImageElement;
                                if (target.src !== courseCoverFallback) {
                                  target.src = courseCoverFallback;
                                }
                              }}
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                            {/* Central Hover Play Icon */}
                            <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover/cover:opacity-100 transition-opacity duration-300 pointer-events-none">
                              <div className="h-12 w-12 rounded-full bg-[#E31B23]/95 border border-[#FFFFFF]/40 text-[#FFFFFF] flex items-center justify-center shadow-lg transform scale-75 group-hover/cover:scale-100 transition-transform duration-300">
                                <Play className="h-5 w-5 fill-current pr-0.5" />
                              </div>
                            </div>
                          </a>

                          {/* Body Information */}
                          <div className="pt-4 px-1.5 space-y-3">
                            {/* Title */}
                            <a
                              href={courseStandaloneUrl}
                              onClick={(e) => {
                                if (isVisualEditMode) {
                                  e.preventDefault();
                                  return;
                                }
                                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                  e.preventDefault();
                                  onSelectCourse(course, 'lessons');
                                }
                              }}
                              className="block font-display line-clamp-2 text-base font-black leading-snug text-[#FFFFFF] transition-colors hover:text-[#FFE4E4] cursor-pointer"
                            >
                              <span className="ml-1.5 text-[#FFFFFF]/85 font-black">»</span>
                              {course.title}
                            </a>

                            {/* Academic Composition Badges Strip */}
                            <div className="grid grid-cols-3 gap-1.5 pt-1">
                              <div className="flex items-center gap-1 rounded-xl bg-[#151515]/25 border border-[#FFFFFF]/20 px-2 py-1.5 text-[10px] font-bold text-[#FFFFFF]">
                                <Video className="h-3 w-3 text-[#FFFFFF] shrink-0" />
                                <span className="truncate">
                                  {totalVideosCount > 0 ? `${totalVideosCount} فيديو` : `${totalLessonsCount} حصة`}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 rounded-xl bg-[#151515]/25 border border-[#FFFFFF]/20 px-2 py-1.5 text-[10px] font-bold text-[#FFFFFF]">
                                <FileText className="h-3 w-3 text-[#FFFFFF] shrink-0" />
                                <span className="truncate">
                                  {totalFilesCount > 0 ? `${totalFilesCount} مذكرة` : 'مذكرة PDF'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 rounded-xl bg-[#151515]/25 border border-[#FFFFFF]/20 px-2 py-1.5 text-[10px] font-bold text-[#FFFFFF]">
                                <ClipboardCheck className="h-3 w-3 text-[#FFFFFF] shrink-0" />
                                <span className="truncate">
                                  {totalExamsCount > 0 ? `${totalExamsCount} كويز` : 'امتحان'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Dashed Divider + Footer Action Links */}
                        <div className="relative z-10 mt-4 px-2.5 pb-1.5">
                          <div className="border-t border-dashed border-[#FFFFFF]/55 pt-3.5 space-y-2.5">
                            {enrolled ? (
                              <div className="flex items-center gap-2">
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#16A34A] px-3 py-2.5 text-xs font-black text-[#FFFFFF] shadow-sm">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>مشترك</span>
                                </span>
                                <a
                                  href={courseStandaloneUrl}
                                  onClick={(e) => {
                                    if (isVisualEditMode) {
                                      e.preventDefault();
                                      return;
                                    }
                                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                      e.preventDefault();
                                      onSelectCourse(course, 'lessons');
                                    }
                                  }}
                                  className="min-w-0 flex-1 flex items-center justify-between gap-1.5 rounded-xl bg-[#FFFFFF] text-[#15803D] px-3.5 py-2.5 text-xs font-black cursor-pointer hover:bg-[#F3F4F6] shadow-sm transition-colors"
                                >
                                  <span className="flex items-center gap-1.5 truncate">
                                    <Check className="h-4 w-4 shrink-0" />
                                    <span className="truncate">فتح صفحة الحصص والمحاضرات</span>
                                  </span>
                                  <ArrowLeft className="h-4 w-4 shrink-0" />
                                </a>
                              </div>
                            ) : course.price === 0 ? (
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#16A34A] px-2.5 py-2.5 text-xs font-black text-[#FFFFFF] shadow-sm">
                                  <Sparkles className="h-3.5 w-3.5" />
                                  <span>مجاني</span>
                                </span>
                                <a
                                  href={courseStandaloneUrl}
                                  onClick={(e) => {
                                    if (isVisualEditMode) {
                                      e.preventDefault();
                                      return;
                                    }
                                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                      e.preventDefault();
                                      onSelectCourse(course, 'lessons');
                                    }
                                  }}
                                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#FFFFFF] text-[#151515] px-2.5 py-2.5 text-xs font-black hover:bg-[#F3F4F6] shadow-xs transition-colors cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">الدخول للكورس</span>
                                </a>
                                <a
                                  href={courseEnrollUrl}
                                  onClick={(e) => {
                                    if (isVisualEditMode) {
                                      e.preventDefault();
                                      return;
                                    }
                                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                      e.preventDefault();
                                      onSelectCourse(course, 'enroll');
                                    }
                                  }}
                                  className="flex-1 flex items-center justify-center gap-1 bg-[#151515] hover:bg-[#0D0D0F] text-[#FFFFFF] px-2.5 py-2.5 text-xs font-black -rotate-1 hover:rotate-0 [clip-path:polygon(4%_0%,100%_0%,96%_100%,0%_100%)] shadow-md transition-all cursor-pointer"
                                >
                                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
                                  <span className="truncate">دخول مجاني !</span>
                                </a>
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between text-xs px-0.5">
                                  <span className="font-bold text-[#FFFFFF]/90">سعر الاشتراك:</span>
                                  <div className="flex items-center gap-2">
                                    {hasDiscount && (
                                      <span className="rounded-lg bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-black text-[#E31B23] shadow-sm">
                                        خصم {discountPercent}%
                                      </span>
                                    )}
                                    {hasDiscount && (
                                      <span className="font-mono-num text-[11px] text-[#FFFFFF]/70 line-through">
                                        {course.originalPrice} ج.م
                                      </span>
                                    )}
                                    <span className="font-mono-num font-black text-sm text-[#FFFFFF]">
                                      {course.price} {course.priceCurrency || 'ج.م'}
                                    </span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <a
                                    href={courseStandaloneUrl}
                                    onClick={(e) => {
                                      if (isVisualEditMode) {
                                        e.preventDefault();
                                        return;
                                      }
                                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                        e.preventDefault();
                                        onSelectCourse(course, 'lessons');
                                      }
                                    }}
                                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FFFFFF] text-[#151515] py-2.5 text-xs font-black hover:bg-[#F3F4F6] shadow-xs transition-colors cursor-pointer"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    <span>الدخول للكورس</span>
                                  </a>
                                  <a
                                    href={courseEnrollUrl}
                                    onClick={(e) => {
                                      if (isVisualEditMode) {
                                        e.preventDefault();
                                        return;
                                      }
                                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                        e.preventDefault();
                                        onSelectCourse(course, 'enroll');
                                      }
                                    }}
                                    className="flex items-center justify-center gap-1 bg-[#151515] hover:bg-[#0D0D0F] text-[#FFFFFF] py-2.5 text-xs font-black -rotate-1 hover:rotate-0 [clip-path:polygon(4%_0%,100%_0%,96%_100%,0%_100%)] shadow-md transition-all cursor-pointer"
                                  >
                                    <span>الاشتراك في الكورس !</span>
                                  </a>
                                </div>
                              </div>
                            )}

                            {canManageCourses && (
                              <div className="flex items-center gap-1.5 pt-2 border-t border-white/20">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setManagingCourse(course);
                                  }}
                                  className="flex-1 flex items-center justify-center gap-1 rounded-xl bg-white hover:bg-slate-100 text-[#151515] px-2.5 py-2 text-xs font-black shadow-sm transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-[#E31B23]" />
                                  <span>تعديل الكورس والدروس</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setCourseToDelete(course);
                                  }}
                                  className="flex items-center justify-center gap-1 rounded-xl bg-red-600 hover:bg-red-700 text-white px-3 py-2 text-xs font-black shadow-sm transition-colors cursor-pointer"
                                  title="حذف الكورس"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>حذف</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </CoursePostcardFrame>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* بنك الأسئلة التفاعلي */}
            <div className="mt-10 w-full">
              <CoursePostcardFrame className="w-full">
                <div className="relative z-10 p-1">
                  <div className="w-full overflow-hidden rounded-xl border border-[#FFFFFF]/35 bg-[#151515] shadow-md">
                    <img
                      src="/assets/media/question-bank-banner.jpg"
                      alt="بنك الأسئلة التفاعلي - فلسفة ومنطق"
                      className="block h-auto w-full object-cover"
                      loading="lazy"
                    />
                  </div>
                </div>

                <div className="relative z-10 mt-4 px-2.5 pb-1.5">
                  <div className="border-t border-dashed border-[#FFFFFF]/55 pt-3.5 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (isVisualEditMode) return;
                        if (canAccessQuestionBank && safeQuestionBankUrl) {
                          setIsQuestionBankOpen(true);
                        } else {
                          onOpenAuth('login');
                        }
                      }}
                      className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#FFFFFF] px-8 py-3 text-sm font-black text-[#151515] shadow-md transition-colors hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      افتح بنك الأسئلة التفاعلي
                    </button>
                  </div>
                </div>
              </CoursePostcardFrame>
            </div>
          </div>
        );

      case 'features':
        return (
          <div key="features" className={`w-full ${wrapperClass}`}>
            {renderAdminControls()}
            <section id="features" className="space-y-6 w-full">
              <div className="border-b border-neutral-200 pb-4 dark:border-neutral-800">
                <p className="text-xs font-bold text-[#E31B23]">
                  ليه تشترك معانا؟
                </p>
                <h2 className="font-display mt-1 text-2xl font-extrabold text-[#151515] dark:text-white sm:text-3xl">
                  {activeSettings.featuresSectionTitle || 'أهم مميزات المنصة لاجتياز الامتحانات والتفوق'}
                </h2>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400 sm:text-sm">
                  {activeSettings.featuresSectionSubtitle ||
                    'منظومة تعليمية متكاملة تضمن لك أعلى درجات الفهم والمتابعة المستمرة حتى باب لجنة الامتحان.'}
                </p>
              </div>

              {/* 6 Features Grid — Light-Red Postcard Style with Connecting Arrows */}
              <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-12 sm:gap-y-14 lg:gap-y-16 w-full pt-4 px-2 sm:px-3">
                {WHY_CHOOSE_FEATURES.map((feat, idx) => {
                  const IconComp = feat.icon;
                  const showLgHorizArrow = idx === 0 || idx === 1 || idx === 3 || idx === 4;
                  const showSmHorizArrow = idx === 0 || idx === 2 || idx === 4;
                  const showLgRowDrop = idx === 2;
                  const showSmRowDrop = idx === 1 || idx === 3;
                  const showMobileDownArrow = idx < WHY_CHOOSE_FEATURES.length - 1;
                  const maskId = `feature-stamp-mask-${feat.number}`;
                  const handleFeatureCta = () => {
                    if (feat.ctaAction === 'parent' && !currentUser) {
                      onOpenAuth('parent');
                      return;
                    }
                    const coursesEl = document.getElementById('courses');
                    if (coursesEl) {
                      coursesEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    } else {
                      onNavigate('courses');
                    }
                  };

                  return (
                    <div
                      key={feat.number}
                      className="group relative flex flex-col justify-between rounded-2xl border border-[#FCA5A5] bg-gradient-to-br from-[#FFF2F2] via-[#FFE4E4] to-[#FFD8D8] p-6 pt-7 text-[#151515] shadow-[0_12px_26px_-10px_rgba(227,27,35,0.28),0_2px_6px_rgba(21,21,21,0.08)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_18px_32px_-10px_rgba(227,27,35,0.38)] dark:border-[#F87171]/40 dark:from-[#2C1516] dark:via-[#241112] dark:to-[#1D0E0F] dark:text-[#FFFFFF]"
                    >
                      {/* Subtle Horizontal Paper Grain */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-2xl bg-[repeating-linear-gradient(to_bottom,transparent_0px,transparent_6px,rgba(227,27,35,0.035)_6px,rgba(227,27,35,0.035)_7px)] dark:bg-[repeating-linear-gradient(to_bottom,transparent_0px,transparent_6px,rgba(248,113,113,0.05)_6px,rgba(248,113,113,0.05)_7px)]"
                      />

                      {/* Inner Postcard Hairline Frame */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-2.5 rounded-xl border-[1.5px] border-[#F87171]/65 dark:border-[#F87171]/45"
                      />

                      {/* Top-Left Scalloped Postage Stamp */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-4 -left-3 z-20 h-14 w-14 rotate-[7deg] drop-shadow-[0_4px_6px_rgba(21,21,21,0.22)] transition-transform duration-300 group-hover:rotate-[11deg]"
                      >
                        <svg viewBox="0 0 60 60" className="h-full w-full">
                          <defs>
                            <mask id={maskId}>
                              <rect x="4" y="4" width="52" height="52" rx="1" fill="#FFFFFF" />
                              {[10, 20, 30, 40, 50].map((pos) => (
                                <React.Fragment key={pos}>
                                  <circle cx={pos} cy="4" r="3" fill="#000000" />
                                  <circle cx={pos} cy="56" r="3" fill="#000000" />
                                  <circle cx="4" cy={pos} r="3" fill="#000000" />
                                  <circle cx="56" cy={pos} r="3" fill="#000000" />
                                </React.Fragment>
                              ))}
                            </mask>
                          </defs>
                          <rect
                            x="4"
                            y="4"
                            width="52"
                            height="52"
                            className="fill-[#FFFFFF] dark:fill-[#FFE4E4]"
                            mask={`url(#${maskId})`}
                          />
                          <rect x="14" y="14" width="32" height="32" className="fill-[#EF4444]" />
                          <polygon
                            points="30,22 38,30 30,38 22,30"
                            fill="none"
                            stroke="#FEE2E2"
                            strokeWidth="2.4"
                          />
                        </svg>
                      </span>

                      {/* Card Content */}
                      <div className="relative z-10 flex flex-1 flex-col gap-3.5 px-1.5">
                        {/* Header Row: Faceted Medallion (Right) + Title */}
                        <div className="flex items-start gap-3 pl-9">
                          <span className="relative mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center drop-shadow-[0_2px_0_rgba(181,18,27,0.65)] transition-transform duration-300 group-hover:scale-105">
                            {feat.number === '02' ? (
                              <svg
                                viewBox="0 0 60 60"
                                aria-label="علامة استفهام"
                                className="h-full w-full"
                                fill="none"
                              >
                                <path
                                  d="M 41 19 C 41 12 36 8 29.5 8 C 22.5 8 18 13 18 19 C 18 25 22.5 28 27 30 C 30.2 31.5 31 33.5 31 37"
                                  className="stroke-[#DC2626] dark:stroke-[#FCA5A5]/70"
                                  strokeWidth="12.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                                <path
                                  d="M 41 19 C 41 12 36 8 29.5 8 C 22.5 8 18 13 18 19 C 18 25 22.5 28 27 30 C 30.2 31.5 31 33.5 31 37"
                                  className="stroke-[#F87171] dark:stroke-[#EF4444]"
                                  strokeWidth="8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                                <circle
                                  cx="31"
                                  cy="49.5"
                                  r="6.2"
                                  className="fill-[#DC2626] dark:fill-[#FCA5A5]/70"
                                />
                                <circle
                                  cx="31"
                                  cy="49.5"
                                  r="4.2"
                                  className="fill-[#F87171] dark:fill-[#EF4444]"
                                />
                              </svg>
                            ) : (
                              <>
                                <svg
                                  viewBox="0 0 60 60"
                                  aria-hidden="true"
                                  className="absolute inset-0 h-full w-full"
                                >
                                  <polygon
                                    points="30,3 44,6 54,16 57,30 54,44 44,54 30,57 16,54 6,44 3,30 6,16 16,6"
                                    className="fill-[#F87171] stroke-[#DC2626] dark:fill-[#EF4444] dark:stroke-[#FCA5A5]/60"
                                    strokeWidth="2.5"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                                <IconComp className="relative z-10 h-5 w-5 text-[#151515]" strokeWidth={2.4} />
                              </>
                            )}
                          </span>
                          <h3 className="font-display text-base sm:text-lg font-black leading-snug text-[#151515] dark:text-[#FFFFFF] pt-1">
                            {feat.title}
                          </h3>
                        </div>

                        {/* Description with » marker & soft light-red highlighter */}
                        <p className="text-sm font-semibold leading-loose text-[#27272A] dark:text-[#F3F4F6] pr-1">
                          <span className="ml-1.5 font-black text-[#E31B23] dark:text-[#F87171] text-base leading-none">
                            »
                          </span>
                          {feat.descBefore}
                          <mark className="rounded-md bg-[#FCA5A5]/80 px-1.5 py-0.5 font-extrabold text-[#151515] dark:bg-[#EF4444]/40 dark:text-[#FFFFFF]">
                            {feat.descHighlight}
                          </mark>
                          {feat.descAfter}
                        </p>
                      </div>

                      {/* Dashed Divider + Slanted Cut-Paper Tag */}
                      <div className="relative z-10 mt-5 px-1.5">
                        <div className="border-t border-dashed border-[#F87171]/70 dark:border-[#F87171]/45 pt-3.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={handleFeatureCta}
                            className="inline-flex items-center justify-center bg-[#151515] hover:bg-[#E31B23] dark:bg-[#EF4444] dark:hover:bg-[#E31B23] text-[#FFFFFF] text-xs font-black px-4 py-1.5 -rotate-1 hover:rotate-0 [clip-path:polygon(5%_0%,100%_0%,95%_100%,0%_100%)] shadow-xs transition-all cursor-pointer"
                          >
                            {feat.ctaLabel}
                          </button>
                          <span className="font-mono text-xs font-black text-[#B5121B]/75 dark:text-[#FCA5A5]/80">
                            {feat.number}
                          </span>
                        </div>
                      </div>

                      {/* Horizontal Connecting Arrow (RTL: points LEFT into next card) */}
                      {(showLgHorizArrow || showSmHorizArrow) && (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute -left-10 top-1/2 -translate-y-1/2 z-20 h-8 w-10 items-center justify-center ${
                            showLgHorizArrow && showSmHorizArrow
                              ? 'hidden sm:flex'
                              : showLgHorizArrow
                              ? 'hidden lg:flex'
                              : 'hidden sm:flex lg:hidden'
                          }`}
                        >
                          <svg viewBox="0 0 40 24" className="h-6 w-10 overflow-visible">
                            <path
                              d="M 40 12 Q 24 8 8 12"
                              fill="none"
                              stroke="#EF4444"
                              strokeWidth="2.6"
                              strokeDasharray="4 3"
                              strokeLinecap="round"
                              className="dark:stroke-[#F87171]"
                            />
                            <polygon
                              points="0,12 10,6 8,12 10,18"
                              className="fill-[#EF4444] dark:fill-[#F87171]"
                            />
                          </svg>
                        </span>
                      )}

                      {/* Desktop Row-to-Row Arrow (03 -> 04 across the 3-column RTL gutter) */}
                      {showLgRowDrop && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none hidden lg:block absolute -bottom-16 left-1/2 w-[calc(200%+5rem)] h-16 z-10"
                        >
                          <span className="absolute top-0 left-0 w-5 h-8 border-l-[2.5px] border-b-[2.5px] border-dashed border-[#EF4444] dark:border-[#F87171] rounded-bl-2xl" />
                          <span className="absolute top-[29.5px] left-5 right-5 border-t-[2.5px] border-dashed border-[#EF4444] dark:border-[#F87171]" />
                          <span className="absolute top-[29.5px] right-0 w-5 h-[26px] border-t-[2.5px] border-r-[2.5px] border-dashed border-[#EF4444] dark:border-[#F87171] rounded-tr-2xl" />
                          <span className="absolute bottom-[1px] right-[-5px] w-0 h-0 border-x-[6px] border-x-transparent border-t-[10px] border-t-[#EF4444] dark:border-t-[#F87171]" />
                        </span>
                      )}

                      {/* Tablet Row-to-Row Arrow (02 -> 03 and 04 -> 05 across the 2-column RTL gutter) */}
                      {showSmRowDrop && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none hidden sm:block lg:hidden absolute -bottom-14 left-1/2 w-[calc(100%+2.5rem)] h-14 z-10"
                        >
                          <span className="absolute top-0 left-0 w-4 h-7 border-l-[2.5px] border-b-[2.5px] border-dashed border-[#EF4444] dark:border-[#F87171] rounded-bl-xl" />
                          <span className="absolute top-[25.5px] left-4 right-4 border-t-[2.5px] border-dashed border-[#EF4444] dark:border-[#F87171]" />
                          <span className="absolute top-[25.5px] right-0 w-4 h-[22px] border-t-[2.5px] border-r-[2.5px] border-dashed border-[#EF4444] dark:border-[#F87171] rounded-tr-xl" />
                          <span className="absolute bottom-[1px] right-[-5px] w-0 h-0 border-x-[6px] border-x-transparent border-t-[10px] border-t-[#EF4444] dark:border-t-[#F87171]" />
                        </span>
                      )}

                      {/* Mobile Downward Arrow (01 -> 02 -> 03 -> 04 -> 05 -> 06) */}
                      {showMobileDownArrow && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none flex sm:hidden absolute -bottom-12 left-1/2 -translate-x-1/2 z-20 h-12 w-6 items-center justify-center"
                        >
                          <svg viewBox="0 0 24 48" className="h-12 w-6 overflow-visible">
                            <path
                              d="M 12 0 L 12 39"
                              fill="none"
                              stroke="#EF4444"
                              strokeWidth="2.6"
                              strokeDasharray="4 3"
                              strokeLinecap="round"
                              className="dark:stroke-[#F87171]"
                            />
                            <polygon
                              points="12,47 6,37 12,39 18,37"
                              className="fill-[#EF4444] dark:fill-[#F87171]"
                            />
                          </svg>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="w-full space-y-12 pb-28 transition-all duration-300">
      {/* Render All Ordered Sections with "+ Add Here" buttons in between when in Visual Edit Mode */}
      {renderInsertHereButton(0)}
      {sectionsList.map((sec, idx) => (
        <React.Fragment key={sec.id}>
          {renderSection(sec, idx)}
          {renderInsertHereButton(idx + 1)}
        </React.Fragment>
      ))}

      {/* FIXED BOTTOM BUTTONS FOR VISUAL EDIT MODE ONLY */}
      {isVisualEditMode && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[95%] max-w-4xl pointer-events-none flex flex-col items-center gap-2">
          {saveToast && (
            <div className="pointer-events-auto px-5 py-2.5 rounded-2xl bg-emerald-600 text-white border border-emerald-400 text-xs font-black shadow-xl animate-bounce">
              {saveToast}
            </div>
          )}
          <div className="pointer-events-auto bg-slate-950/95 backdrop-blur-xl border border-amber-400/50 rounded-2xl px-3 py-2.5 shadow-2xl flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => handleOpenAddHeroItem('left_card')}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>🖼️ + إضافة صور أو عناصر بالواجهة</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingHeroBox(!editingHeroBox);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{editingHeroBox ? 'إغلاق تعديل الواجهة' : '✏️ تعديل نصوص وصور البطاقة'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenAddModalAtPosition(1)}
              className="px-3.5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ إضافة قسم (نص / صورة / فيديو) 🎬</span>
            </button>

            <button
              type="button"
              onClick={() => setShowColorPickerModal(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-lg shadow-amber-500/30 transition-all border border-amber-300 animate-pulse"
            >
              <Sparkles className="w-3.5 h-3.5 text-slate-950" />
              <span>🎨 تخصيص ألوان المنصة</span>
            </button>

            <button
              type="button"
              onClick={handleSaveAllChanges}
              className="px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ التغييرات ✅</span>
            </button>

            {onExitVisualEditMode && (
              <button
                type="button"
                onClick={onExitVisualEditMode}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer border border-slate-700 transition-all"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>العودة للأدمن</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modal to Add / Edit Extra Item (Images / Videos / Text / Button) Directly Inside the Hero Section */}
      {showHeroExtraModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm overflow-y-auto p-4 sm:p-8 flex items-center justify-center animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[32px] w-full max-w-2xl p-6 sm:p-8 space-y-5 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    {editingHeroItemId ? 'تعديل العنصر في المنطقة الترحيبية' : 'إضافة صور أو عناصر أخرى في المنطقة الترحيبية'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    أضف صورة، فيديو، نص، أو زر تفاعلي ليظهر مباشرة داخل البانر الرئيسي العلوي
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHeroExtraModal(false)}
                className="p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHeroExtraItem} className="space-y-4 text-xs">
              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                  موضع الظهور داخل المنطقة الترحيبية:
                </label>
                <select
                  value={heroItemPlacement}
                  onChange={(e) => setHeroItemPlacement(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                >
                  <option value="left_card">في جانب البطاقة اليسرى (أسفل بطاقة المشرف)</option>
                  <option value="right_column">في الجانب الأيمن (أسفل النص والأزرار)</option>
                  <option value="bottom_full">بعرض المنطقة الترحيبية بالكامل (أسفل النص والبطاقة معاً)</option>
                </select>
              </div>

              {/* Image Upload or URL */}
              <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
                <label className="block font-black text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-emerald-600" />
                  <span>إرفاق صورة (رفع من جهازك أو رابط مباشر):</span>
                </label>
                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <input
                    type="text"
                    value={(heroItemImageUrl || '').startsWith('data:') ? 'تم رفع الصورة من الجهاز ✅' : (heroItemImageUrl ?? '')}
                    onChange={(e) => setHeroItemImageUrl(e.target.value)}
                    placeholder="ضع رابط الصورة أو ارفعها من جهازك بالزر المجاور..."
                    className="flex-1 w-full px-3.5 py-2.5 rounded-xl border border-emerald-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-[11px]"
                    dir="ltr"
                  />
                  <label className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs cursor-pointer flex items-center justify-center gap-1.5 shrink-0 shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع صورة من جهازك 🖼️</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          compressImageFile(file, 1200, 0.8).then((base64) => {
                            if (base64) setHeroItemImageUrl(base64);
                          });
                        }
                      }}
                    />
                  </label>
                  {heroItemImageUrl && (
                    <button
                      type="button"
                      onClick={() => setHeroItemImageUrl('')}
                      className="px-3 py-2.5 rounded-xl bg-[#E31B23]/10 text-[#E31B23] font-bold text-xs cursor-pointer"
                    >
                      مسح
                    </button>
                  )}
                </div>
                {heroItemImageUrl && (
                  <div className="max-h-40 overflow-hidden rounded-xl border border-emerald-200 bg-white p-1 flex justify-center">
                    <img src={heroItemImageUrl} alt="preview" className="max-h-36 object-contain" />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                    عنوان العنصر (اختياري):
                  </label>
                  <input
                    type="text"
                    value={heroItemTitle}
                    onChange={(e) => setHeroItemTitle(e.target.value)}
                    placeholder="مثال: جدول المراجعات أو تهنئة الأوائل"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                    شارة صغيرة أعلى العنوان (اختياري):
                  </label>
                  <input
                    type="text"
                    value={heroItemBadge}
                    onChange={(e) => setHeroItemBadge(e.target.value)}
                    placeholder="مثال: هام جداً 🔥"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                  نص أو وصف إضافي (اختياري):
                </label>
                <textarea
                  rows={2}
                  value={heroItemSubtitle}
                  onChange={(e) => setHeroItemSubtitle(e.target.value)}
                  placeholder="اكتب أي تفاصيل أو نصوص تريد إظهارها مع الصورة..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                    رابط فيديو (اختياري - يوتيوب أو MP4):
                  </label>
                  <input
                    type="text"
                    value={heroItemVideoUrl}
                    onChange={(e) => setHeroItemVideoUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-[11px]"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                    نص زر التوجيه (اختياري):
                  </label>
                  <input
                    type="text"
                    value={heroItemButtonText}
                    onChange={(e) => setHeroItemButtonText(e.target.value)}
                    placeholder="مثال: اشترك الآن"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowHeroExtraModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer shadow-md"
                >
                  {editingHeroItemId ? 'حفظ التعديلات ✅' : 'إضافة وحفظ في المنطقة الترحيبية الآن +'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-Page Modal to Add or Edit Text + Image + Video Block at Any Position */}
      {showAddBlockModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm overflow-y-auto p-4 sm:p-8 flex items-center justify-center animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[32px] w-full max-w-3xl p-6 sm:p-8 space-y-5 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#E31B23] text-white flex items-center justify-center font-black">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    {editingBlockId ? 'تعديل محتوى القسم المخصص' : 'إضافة نص أو صورة أو فيديو في الصفحة الرئيسية'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    يمكنك إضافة عنوان ونص، أو رفع صورة من جهازك، أو وضع رابط فيديو (يوتيوب / VCDN / MP4) ليشتغل في الصفحة الرئيسية
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddBlockModal(false)}
                className="p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomBlock} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-[#E31B23]" />
                    <span>العنوان الرئيسي (اختياري):</span>
                  </label>
                  <input
                    type="text"
                    value={newBlockTitle}
                    onChange={(e) => setNewBlockTitle(e.target.value)}
                    placeholder="مثال: فيديو تعريفي بالمنصة أو إعلان هام للطلاب"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>

                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                    شارة صغيرة أعلى العنوان (اختياري):
                  </label>
                  <input
                    type="text"
                    value={newBlockBadge}
                    onChange={(e) => setNewBlockBadge(e.target.value)}
                    placeholder="مثال: جديد وحصري ✨"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">
                  النص أو الشرح التفصيلي (اختياري):
                </label>
                <textarea
                  rows={3}
                  value={newBlockSubtitle}
                  onChange={(e) => setNewBlockSubtitle(e.target.value)}
                  placeholder="اكتب أي نصوص أو تفاصيل تريد إظهارها للطلاب في هذا الجزء..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              {/* Image Upload or URL */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <label className="block font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-emerald-600" />
                  <span>إضافة صورة في هذا الجزء (رفع من جهازك أو رابط مباشر):</span>
                </label>
                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <input
                    type="text"
                    value={(newBlockImageUrl || '').startsWith('data:') ? 'تم رفع صورة من الجهاز ✅' : (newBlockImageUrl ?? '')}
                    onChange={(e) => setNewBlockImageUrl(e.target.value)}
                    placeholder="ضع رابط الصورة هنا أو ارفعها من جهازك..."
                    className="flex-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-[11px]"
                    dir="ltr"
                  />
                  <label className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs cursor-pointer flex items-center justify-center gap-1.5 shrink-0 shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع صورة من الجهاز 🖼️</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          compressImageFile(file, 1200, 0.8).then((base64) => {
                            if (base64) setNewBlockImageUrl(base64);
                          });
                        }
                      }}
                    />
                  </label>
                  {newBlockImageUrl && (
                    <button
                      type="button"
                      onClick={() => setNewBlockImageUrl('')}
                      className="px-3 py-2.5 rounded-xl bg-[#E31B23]/10 text-[#E31B23] font-bold text-xs cursor-pointer"
                    >
                      مسح الصورة
                    </button>
                  )}
                </div>
                {newBlockImageUrl && (
                  <div className="max-h-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 flex justify-center">
                    <img src={newBlockImageUrl} alt="preview" className="max-h-36 object-contain" />
                  </div>
                )}
              </div>

              {/* Video URL or Upload */}
              <div className="p-4 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/35 space-y-2">
                <label className="block font-black text-[#151515] dark:text-[#FFFFFF] flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-[#E31B23]" />
                  <span>إضافة فيديو يعمل بمشغل المنصة (رابط يوتيوب / Google Drive / MP4):</span>
                </label>
                <input
                  type="text"
                  value={newBlockVideoUrl}
                  onChange={(e) => setNewBlockVideoUrl(e.target.value)}
                  placeholder="مثال: https://www.youtube.com/watch?v=... أو رابط الفيديو"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E31B23]/20 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-[11px]"
                  dir="ltr"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">نص الزر (اتركه فارغاً بدون زر):</label>
                  <input
                    type="text"
                    value={newBlockButtonText}
                    onChange={(e) => setNewBlockButtonText(e.target.value)}
                    placeholder="مثال: تصفح الكورسات"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">وجهة الزر عند الضغط:</label>
                  <select
                    value={newBlockTargetView}
                    onChange={(e) => setNewBlockTargetView(e.target.value as AppView)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  >
                    <option value="courses">صفحة الكورسات</option>
                    <option value="signup">صفحة إنشاء حساب</option>
                    <option value="login">صفحة تسجيل الدخول</option>
                    <option value="forum">منتدى النقاش</option>
                  </select>
                </div>
                <div>
                  <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">لون خلفية القسم:</label>
                  <select
                    value={newBlockTheme}
                    onChange={(e) => setNewBlockTheme(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  >
                    <option value="indigo">أزرق ملكي داكن (Indigo)</option>
                    <option value="slate">أبيض فاتح كلاسيكي (Light Card)</option>
                    <option value="emerald">أخضر زمردي (Emerald)</option>
                    <option value="amber">ذهبي دافئ (Amber)</option>
                    <option value="rose">وردي داكن (Rose)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddBlockModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black cursor-pointer shadow-md"
                >
                  {editingBlockId ? 'حفظ تعديلات القسم ✅' : 'إضافة القسم في الصفحة الرئيسية الآن +'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

            {/* Platform Theme Color Customizer Modal (Admin Visual Editor Only) */}
      {isVisualEditMode && showColorPickerModal && (
        <div className="fixed inset-0 z-[99999] bg-black/75 backdrop-blur-md flex items-center justify-center p-4" dir="rtl">
          <div className="bg-slate-900 border-2 border-amber-500/50 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl text-white space-y-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-base">تخصيص ألوان أجزاء المنصة</h3>
                  <p className="text-xs text-slate-400">تحكم كامل في الألوان والأزرار وخلفيات المنصة</p>
                </div>
              </div>
              <button
                onClick={() => setShowColorPickerModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              {/* Primary Accent Color */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-[#E31B23]">لون الأزرار والعناصر الرئيسية</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={customPrimaryColor ?? '#E31B23'}
                    onChange={(e) => setCustomPrimaryColor(e.target.value)}
                    className="w-12 h-10 rounded-xl cursor-pointer bg-[#0D0D0F] border border-[#27272A]"
                  />
                  <input
                    type="text"
                    value={customPrimaryColor ?? '#E31B23'}
                    onChange={(e) => setCustomPrimaryColor(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#0D0D0F] border border-[#27272A] font-mono text-xs text-white"
                  />
                </div>
              </div>

              {/* Background Color */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-300">لون الخلفية العامة للمنصة (Background)</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={customBgColor ?? '#0D0D0F'}
                    onChange={(e) => setCustomBgColor(e.target.value)}
                    className="w-12 h-10 rounded-xl cursor-pointer bg-[#0D0D0F] border border-[#27272A]"
                  />
                  <input
                    type="text"
                    value={customBgColor ?? '#0D0D0F'}
                    onChange={(e) => setCustomBgColor(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#0D0D0F] border border-[#27272A] font-mono text-xs text-white"
                  />
                </div>
              </div>

              {/* Quick Presets */}
              <div className="space-y-2 pt-2">
                <label className="text-xs font-black text-[#A1A1AA]">نماذج ألوان جاهزة بضغطة زر:</label>
                <div className="grid grid-cols-2 gap-2">
                  {THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyColors(preset.primaryColor, preset.bgColor, preset.textColor)}
                      className="p-2 rounded-xl border text-xs font-bold hover:scale-102 transition-transform cursor-pointer text-right"
                      style={{
                        backgroundColor: preset.bgColor,
                        color: preset.textColor,
                        borderColor: preset.primaryColor,
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  applyColors(customPrimaryColor, customBgColor, customTextColor);
                  setShowColorPickerModal(false);
                }}
                className="flex-1 py-3 px-4 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-sm shadow-lg shadow-[#E31B23]/25 cursor-pointer transition-colors"
              >
                تطبيق وحفظ الألوان الآن ✅
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isVisualEditMode) return;
                  resetPlatformThemeColors(true);
                  const next: PlatformSettings = {
                    ...draftSettings,
                    customTheme: {
                      enabled: false,
                      primaryColor: '',
                      bgColor: '',
                      textColor: '',
                      updatedAt: Date.now(),
                    },
                  };
                  setDraftSettings(next);
                  if (onSaveVisualSettings) onSaveVisualSettings(next);
                  setSaveToast('✅ تم إرجاع الألوان الافتراضية للمنصة للجميع.');
                  setShowColorPickerModal(false);
                }}
                className="px-3.5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                الافتراضي
              </button>
              <button
                type="button"
                onClick={() => setShowColorPickerModal(false)}
                className="px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {isQuestionBankOpen &&
        canAccessQuestionBank &&
        safeQuestionBankUrl &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#0D0D0F]"
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-label="بنك الأسئلة التفاعلي"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/15 bg-[#151515] px-4 py-3 text-white shadow-md">
              <h3 className="truncate text-sm font-black sm:text-base">
                بنك الأسئلة التفاعلي — فلسفة ومنطق
              </h3>
              <button
                type="button"
                onClick={() => setIsQuestionBankOpen(false)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#E31B23] px-4 py-2 text-xs font-black text-white transition-colors hover:bg-[#B5121B]"
              >
                <X className="h-4 w-4" />
                <span>إغلاق</span>
              </button>
            </div>
            <div className="relative min-h-0 flex-1 w-full bg-white">
              {isQuestionBankLoading && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-white/90 gap-3">
                  <div className="w-8 h-8 border-4 border-[#E31B23] border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-black text-slate-800">جاري تحميل بنك الأسئلة التفاعلي...</span>
                </div>
              )}
              <iframe
                srcDoc={questionBankHtml || undefined}
                src={questionBankHtml ? undefined : safeQuestionBankUrl}
                title="بنك الأسئلة التفاعلي — فلسفة ومنطق"
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                className="block h-full w-full border-0 bg-white"
              />
            </div>
          </div>,
          document.body
        )}

      {/* Delete Course Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(courseToDelete)}
        title="حذف الكورس نهائياً"
        message={
          courseToDelete
            ? `هل أنت متأكد من رغبتك في حذف الكورس "${courseToDelete.title}"؟\nسيتم حذف جميع الدروس والفيديوهات والامتحانات التابعة له نهائياً.`
            : ''
        }
        confirmLabel={isDeletingCourse ? 'جاري الحذف...' : 'نعم، احذف الكورس'}
        onConfirm={handleConfirmDeleteCourse}
        onCancel={() => setCourseToDelete(null)}
      />

      {/* Course Lesson / Content Manager Modal */}
      {managingCourse && (
        <CourseLessonManagerModal
          isOpen={Boolean(managingCourse)}
          onClose={() => setManagingCourse(null)}
          course={managingCourse}
          onSaveCourse={handleSaveCourseFromModal}
        />
      )}
    </div>
  );
};
