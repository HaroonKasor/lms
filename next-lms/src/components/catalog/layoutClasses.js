// Shared layout classes; a plain module so server and client files can both use it.

/** Page column: 1200 wide at 1440 (120px sides, Figma B1.1 / B10.1). */
export const CONTAINER = 'mx-auto w-full max-w-[1440px] px-4 sm:px-10 xl:px-[120px]';

/**
 * Learner/Button with a blue label and no fill (Figma "ดูคอร์ส", "ข้ามข้อนี้",
 * "ออกจากแบบทดสอบ"): 44 high pill. Written out because buttonClasses' ghost
 * colour would compete with a second text colour class.
 */
export const BRAND_TEXT_BUTTON =
    'relative inline-flex h-11 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-pill px-4 text-body-lg font-medium text-brand-strong ' +
    'transition-colors duration-150 ease-out motion-reduce:transition-none ui-hover:bg-hover ' +
    'outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus ' +
    'disabled:cursor-not-allowed disabled:opacity-40 sm:px-5';
