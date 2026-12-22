'use client';

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { YOUTUBE_ORIGIN, YT_STATE, commandMessage, embedUrl, errorKind, listeningMessage, readMessage } from './youtube';

const READY_TIMEOUT_MS = 15000;
const HANDSHAKE_EVERY_MS = 250;
const TICK_MS = 250;

const noopSubscribe = () => () => {};
const clientOrigin = () => window.location.origin;
const serverOrigin = () => null;

/**
 * YouTube clip in a youtube-nocookie embed. YouTube's own controls and
 * keyboard are off, so seeking only happens through the player (no-skip
 * clamp). Never autoplays: playback starts from a learner action.
 * YouTube reports time a few times a second; between reports the time is
 * extrapolated so the seek bar and the no-skip tracker move smoothly.
 *
 * Handle: play(), pause(), seek(t), cue(t), setMuted(bool), getTime()
 */
const YouTubeMedia = forwardRef(function YouTubeMedia({ youtubeId, title, poster, start = 0, onReady, onTime, onPlayState, onEnded, onError }, ref) {
    // The embed needs our origin; render it only on the client.
    const origin = useSyncExternalStore(noopSubscribe, clientOrigin, serverOrigin);
    const rawId = useId();
    const frameId = `yt-${rawId.replace(/[^A-Za-z0-9_-]/g, '')}`;
    const frameRef = useRef(null);
    const [initialStart] = useState(() => Math.max(0, Math.floor(Number(start) || 0)));
    const media = useRef({ ready: false, time: initialStart, at: 0, duration: 0, playing: false, ended: false, failed: false, captionsOff: false });
    const callbacks = useRef({ onReady, onTime, onPlayState, onEnded, onError });

    useEffect(() => {
        callbacks.current = { onReady, onTime, onPlayState, onEnded, onError };
    }, [onReady, onTime, onPlayState, onEnded, onError]);

    const src = origin ? embedUrl(youtubeId, { origin, start: initialStart }) : null;

    const post = (message) => {
        try {
            frameRef.current?.contentWindow?.postMessage(message, YOUTUBE_ORIGIN);
        } catch {
            // The frame is gone or navigating; the next command retries.
        }
    };
    const command = (func, args = []) => post(commandMessage(func, args, frameId));

    const estimate = () => {
        const m = media.current;
        if (!m.playing) return m.time;
        const t = m.time + (performance.now() - m.at) / 1000;
        return m.duration > 0 ? Math.min(t, m.duration) : t;
    };

    const setTime = (t) => {
        media.current.time = Math.max(0, Number(t) || 0);
        media.current.at = performance.now();
    };

    useImperativeHandle(ref, () => ({
        play: () => command('playVideo'),
        pause: () => command('pauseVideo'),
        seek: (t) => {
            setTime(t);
            media.current.ended = false;
            command('seekTo', [Math.max(0, Number(t) || 0), true]);
        },
        cue: (t) => {
            setTime(t);
            command('cueVideoById', [{ videoId: youtubeId, startSeconds: Math.max(0, Number(t) || 0) }]);
        },
        setMuted: (muted) => command(muted ? 'mute' : 'unMute'),
        getTime: estimate,
    }));

    useEffect(() => {
        if (!src) return undefined;
        const m = media.current;
        let handshake = null;
        let tries = 0;

        const applyState = (state) => {
            const st = Number(state);
            if (!Number.isFinite(st)) return;
            const playing = st === YT_STATE.PLAYING;
            // YouTube may switch its own captions on when playback starts
            // (viewer preference); ours come from the course transcript.
            if (playing && !m.captionsOff) {
                m.captionsOff = true;
                command('unloadModule', ['captions']);
                command('setOption', ['captions', 'track', {}]);
            }
            if (playing !== m.playing) {
                // Re-base the extrapolation at the moment the state flips.
                m.time = estimate();
                m.at = performance.now();
                m.playing = playing;
                callbacks.current.onPlayState?.(playing);
            }
            if (st === YT_STATE.ENDED && !m.ended) {
                m.ended = true;
                if (m.duration > 0) setTime(m.duration);
                callbacks.current.onEnded?.();
            } else if (playing) {
                m.ended = false;
            }
        };

        const markReady = (info) => {
            if (m.ready) return;
            m.ready = true;
            clearInterval(handshake);
            const duration = Number(info?.duration);
            if (Number.isFinite(duration) && duration > 0) m.duration = duration;
            for (const name of ['onReady', 'onStateChange', 'onError']) command('addEventListener', [name]);
            // Our captions come from the course transcript; YouTube's own
            // captions would sit on top of them.
            command('unloadModule', ['captions']);
            command('unloadModule', ['cc']);
            callbacks.current.onReady?.({ duration: m.duration || null });
        };

        const onMessage = (event) => {
            const message = readMessage(event, frameRef.current?.contentWindow);
            if (!message) return;
            const { event: name, info } = message;
            if (name === 'onReady' || name === 'initialDelivery') markReady(info);
            if ((name === 'infoDelivery' || name === 'initialDelivery') && info && typeof info === 'object') {
                const duration = Number(info.duration);
                if (Number.isFinite(duration) && duration > 0) m.duration = duration;
                const current = Number(info.currentTime);
                if (Number.isFinite(current)) setTime(current);
                if (info.playerState !== undefined) applyState(info.playerState);
                if (!m.ready && Number.isFinite(current)) markReady(info);
            } else if (name === 'onStateChange') {
                applyState(info);
            } else if (name === 'onError') {
                if (m.failed) return;
                m.failed = true;
                callbacks.current.onError?.(errorKind(info));
            }
        };
        window.addEventListener('message', onMessage);

        // "listening" until YouTube answers; it ignores messages sent before it loads.
        handshake = setInterval(() => {
            tries += 1;
            post(listeningMessage(frameId));
            if (tries > READY_TIMEOUT_MS / HANDSHAKE_EVERY_MS) clearInterval(handshake);
        }, HANDSHAKE_EVERY_MS);

        const timeout = setTimeout(() => {
            if (!m.ready && !m.failed) {
                m.failed = true;
                callbacks.current.onError?.('network');
            }
        }, READY_TIMEOUT_MS);

        let last = -1;
        const tick = setInterval(() => {
            if (!m.ready) return;
            const t = estimate();
            if (Math.abs(t - last) < 0.01) return;
            last = t;
            callbacks.current.onTime?.(t, m.duration || null);
        }, TICK_MS);

        return () => {
            window.removeEventListener('message', onMessage);
            clearInterval(handshake);
            clearInterval(tick);
            clearTimeout(timeout);
        };
        // The embed is rebuilt (new key) for a new clip or a retry.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [src]);

    // Before the embed can mount (server render), show the clip's own thumbnail.
    if (!src) return poster ? <img src={poster} alt="" className="size-full object-cover" /> : null;

    return (
        <iframe
            ref={frameRef}
            id={frameId}
            src={src}
            title={title}
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            className="size-full border-0 bg-ink"
        />
    );
});

export default YouTubeMedia;
