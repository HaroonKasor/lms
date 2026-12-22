'use client';

import { forwardRef, useImperativeHandle, useRef } from 'react';

/**
 * MP4 clip from GET /api/media/stream/[id] (session cookie, HTTP Range).
 * No native controls: every seek goes through the player so the no-skip
 * clamp applies. When the element fails, a 1-byte range probe tells a
 * network problem (B6.2) apart from 401 / 403 / 404 (B6.3).
 *
 * Handle: play(), pause(), seek(t), cue(t), setMuted(bool), getTime()
 */
const Html5Media = forwardRef(function Html5Media({ mediaItemId, title, poster, onReady, onTime, onPlayState, onEnded, onError }, ref) {
    const videoRef = useRef(null);
    const src = `/api/media/stream/${Number(mediaItemId)}`;

    useImperativeHandle(ref, () => ({
        play: () => {
            const result = videoRef.current?.play();
            if (result && typeof result.catch === 'function') result.catch(() => onPlayState?.(false));
        },
        pause: () => videoRef.current?.pause(),
        seek: (time) => {
            if (videoRef.current) videoRef.current.currentTime = Math.max(0, Number(time) || 0);
        },
        cue: (time) => {
            if (videoRef.current) videoRef.current.currentTime = Math.max(0, Number(time) || 0);
        },
        setMuted: (muted) => {
            if (videoRef.current) videoRef.current.muted = Boolean(muted);
        },
        getTime: () => videoRef.current?.currentTime ?? 0,
    }), [onPlayState]);

    const classify = async () => {
        try {
            const response = await fetch(src, { method: 'GET', credentials: 'same-origin', headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
            try {
                await response.body?.cancel();
            } catch {
                // The probe body is never read.
            }
            if (response.status === 401) return 'session';
            if (response.status === 403) return 'forbidden';
            if (response.status === 404 || response.status === 400) return 'removed';
            return 'network';
        } catch {
            return 'network';
        }
    };

    return (
        <video
            ref={videoRef}
            src={src}
            title={title}
            poster={poster || undefined}
            preload="metadata"
            playsInline
            controls={false}
            controlsList="nodownload noplaybackrate"
            disablePictureInPicture
            onContextMenu={(event) => event.preventDefault()}
            onLoadedMetadata={(event) => onReady?.({ duration: event.currentTarget.duration })}
            onTimeUpdate={(event) => onTime?.(event.currentTarget.currentTime, event.currentTarget.duration)}
            onPlay={() => onPlayState?.(true)}
            onPause={() => onPlayState?.(false)}
            onEnded={() => onEnded?.()}
            onError={async () => onError?.(await classify())}
            className="size-full bg-ink object-contain"
        />
    );
});

export default Html5Media;
