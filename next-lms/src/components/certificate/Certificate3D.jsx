'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { RotateCcw } from 'lucide-react';
import { cx } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import { shouldUseStaticFallback } from './certificate3dHelpers';

// The 3D bundle (three + r3f) is only fetched once the card scrolls into view.
// Reduced motion, no WebGL or a low-end device keep the static image.
// variant "inline" (landing step card): the flip control sits on the card, so
// nothing below it appears late and shifts the layout.
const Certificate3DScene = dynamic(() => import('./Certificate3DScene'), { ssr: false });

function detectWebGL() {
    try {
        const canvas = document.createElement('canvas');
        return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
        return false;
    }
}

export default function Certificate3D({
    frontSrc,
    fallbackSrc,
    verifyUrl,
    code,
    issuedAt,
    learnerName,
    courseTitle,
    className = '',
    variant = 'default',
    imageClassName = 'rounded-xl',
}) {
    const wrapperRef = useRef(null);
    const [mode, setMode] = useState('pending'); // pending | static | 3d
    const [visible, setVisible] = useState(false);
    const [sceneReady, setSceneReady] = useState(false);
    const [flipped, setFlipped] = useState(false);

    useEffect(() => {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        const useStatic = shouldUseStaticFallback({
            prefersReducedMotion: reduced.matches,
            hasWebGL: detectWebGL(),
            hardwareConcurrency: navigator.hardwareConcurrency,
            deviceMemory: navigator.deviceMemory,
        });
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMode(useStatic ? 'static' : '3d');
    }, []);

    useEffect(() => {
        const node = wrapperRef.current;
        if (mode !== '3d' || !node) return undefined;
        if (typeof IntersectionObserver === 'undefined') {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setVisible(true);
            return undefined;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setVisible(true);
                    observer.disconnect();
                }
            },
            { rootMargin: '200px' },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [mode]);

    const toggleFlip = useCallback(() => setFlipped((value) => !value), []);
    const handleReady = useCallback(() => setSceneReady(true), []);

    const label = `ใบประกาศนียบัตรของ ${learnerName} หลักสูตร ${courseTitle} รหัส ${code} ออกให้เมื่อ ${issuedAt}`;
    const show3d = mode === '3d' && visible;
    const flipLabel = flipped ? 'ดูด้านหน้า' : 'พลิกดูด้านหลัง';
    const inline = variant === 'inline';

    return (
        <div className={cx('relative flex w-full flex-col items-center gap-4', className)}>
            <div
                ref={wrapperRef}
                role="img"
                aria-label={label}
                className="relative w-full"
                style={{ aspectRatio: '1520 / 1074', maxWidth: inline ? undefined : 760 }}
            >
                <img
                    src={fallbackSrc}
                    alt={label}
                    width={1520}
                    height={1074}
                    className={cx(
                        'absolute inset-0 h-full w-full object-contain transition-opacity duration-300 motion-reduce:transition-none',
                        imageClassName,
                        show3d && sceneReady ? 'pointer-events-none opacity-0' : 'opacity-100',
                    )}
                    draggable={false}
                />
                {show3d ? (
                    <div className="absolute inset-0">
                        <Certificate3DScene
                            frontSrc={frontSrc}
                            verifyUrl={verifyUrl}
                            code={code}
                            issuedAt={issuedAt}
                            flipped={flipped}
                            onFlip={toggleFlip}
                            onReady={handleReady}
                        />
                    </div>
                ) : null}
            </div>
            {show3d && sceneReady ? (
                inline ? (
                    <button
                        type="button"
                        onClick={toggleFlip}
                        aria-pressed={flipped}
                        aria-label={flipLabel}
                        title={flipLabel}
                        className={cx('absolute bottom-2 right-2 inline-flex size-9 items-center justify-center rounded-pill border border-line bg-surface text-ink-icon shadow-elev-sm ui-hover:bg-hover', focusRing)}
                    >
                        <RotateCcw aria-hidden="true" size={16} />
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={toggleFlip}
                        aria-pressed={flipped}
                        className={cx('rounded-pill border border-line-strong bg-surface px-5 py-2 text-body-sm font-semibold text-ink shadow-elev-xs ui-hover:bg-hover', focusRing)}
                    >
                        {flipLabel}
                    </button>
                )
            ) : null}
        </div>
    );
}
