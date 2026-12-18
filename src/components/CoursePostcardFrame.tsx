import React, { useId } from 'react';

interface CoursePostcardFrameProps {
  children: React.ReactNode;
  className?: string;
  href?: string;
  carouselCard?: boolean;
}

/**
 * Vintage postcard course card frame in the primary brand red (#E31B23):
 * subtle paper grain, inner hairline inset frame, and top-left overhanging
 * perforated postage stamp matching the platform's features section.
 */
export const CoursePostcardFrame: React.FC<CoursePostcardFrameProps> = ({
  children,
  className = '',
  href,
  carouselCard = false,
}) => {
  const rawId = useId();
  const maskId = `course-stamp-mask-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const shellClasses = [
    'group relative flex flex-col justify-between rounded-2xl border-2 border-[#E31B23]',
    'bg-gradient-to-br from-[#E31B23] via-[#DC1820] to-[#C2141B] p-4 text-[#FFFFFF]',
    'shadow-[0_14px_28px_-10px_rgba(227,27,35,0.45),0_4px_10px_rgba(21,21,21,0.12)]',
    'transition-all duration-300 hover:-translate-y-1',
    'hover:shadow-[0_20px_36px_-10px_rgba(227,27,35,0.58)]',
    'dark:border-[#E31B23] dark:from-[#D4171F] dark:via-[#BE131A] dark:to-[#9F0F15]',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const decorativeLayers = (
    <>
      {/* Subtle Horizontal Paper Grain */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl bg-[repeating-linear-gradient(to_bottom,transparent_0px,transparent_6px,rgba(255,255,255,0.075)_6px,rgba(255,255,255,0.075)_7px)]"
      />

      {/* Inner Postcard Hairline Frame */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 rounded-xl border-[1.5px] border-[#FFFFFF]/60 dark:border-[#FFFFFF]/45"
      />

      {/* Top-Left Scalloped Postage Stamp */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-4 -left-3 z-20 h-14 w-14 rotate-[7deg] drop-shadow-[0_4px_6px_rgba(21,21,21,0.3)] transition-transform duration-300 group-hover:rotate-[11deg]"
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
            className="fill-[#FFFFFF]"
            mask={`url(#${maskId})`}
          />
          <rect x="14" y="14" width="32" height="32" className="fill-[#E31B23]" />
          <polygon
            points="30,22 38,30 30,38 22,30"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.4"
          />
        </svg>
      </span>
    </>
  );

  if (href) {
    return (
      <a href={href} className={shellClasses}>
        {decorativeLayers}
        {children}
      </a>
    );
  }

  return (
    <div {...(carouselCard ? { 'data-course-carousel-card': '' } : {})} className={shellClasses}>
      {decorativeLayers}
      {children}
    </div>
  );
};
