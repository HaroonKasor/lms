'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import { cx } from './cx';

/**
 * Cover image that fills its box (next/image `fill`). Same-site paths go
 * through the image optimiser; absolute http(s) URLs are shown as-is
 * (`unoptimized`) because no remote hosts are configured. Missing or broken
 * images fall back to a quiet tinted block with an icon.
 */
export default function Cover({ src, alt = '', sizes = '(max-width: 640px) 100vw, 400px', priority = false, className, children }) {
    const [broken, setBroken] = useState(false);
    const usable = typeof src === 'string' && src.trim() && !broken && (/^https?:\/\//i.test(src) || src.startsWith('/'));
    return (
        <div className={cx('relative overflow-hidden bg-muted', className)}>
            {usable ? (
                <Image
                    src={src}
                    alt={alt}
                    fill
                    sizes={sizes}
                    priority={priority}
                    unoptimized={/^https?:\/\//i.test(src)}
                    onError={() => setBroken(true)}
                    className="object-cover"
                />
            ) : (
                <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-muted">
                    <ImageOff size={28} strokeWidth={1.5} className="text-ink-disabled" />
                </div>
            )}
            {children}
        </div>
    );
}
