import { ClockGate } from './components/ClockGate';
import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class PlatformErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع أثناء تحميل الواجهة.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('PlatformErrorBoundary caught:', error, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0D0D0F] text-[#FFFFFF] flex items-center justify-center p-6 font-sans"
        >
          <div className="max-w-md w-full rounded-3xl bg-[#16161A] border border-[#27272A] p-8 text-center space-y-5 shadow-2xl">
            <img
              src="/logo.png"
              alt="شعار منصة المتفلسفة"
              className="w-20 h-20 mx-auto rounded-2xl object-contain bg-[#0D0D0F] p-2 border border-[#27272A]"
            />
            <div className="space-y-2">
              <h1 className="text-xl font-black text-[#FFFFFF]">منصة المتفلسفة التعليمية</h1>
              <p className="text-sm text-[#A1A1AA] leading-relaxed">
                حدث تعارض مؤقت أثناء تحميل الصفحة. اضغط على زر التحديث لإعادة تشغيل المنصة بأمان.
              </p>
              {this.state.message && (
                <p className="text-[11px] font-mono text-[#D97706] bg-black/30 rounded-xl p-2 break-words" dir="ltr">
                  {this.state.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-3 px-6 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] font-black text-sm cursor-pointer transition-colors"
            >
              تحديث وإعادة فتح المنصة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PlatformErrorBoundary>
      <ClockGate>
        <App />
      </ClockGate>
    </PlatformErrorBoundary>
  </StrictMode>
);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

