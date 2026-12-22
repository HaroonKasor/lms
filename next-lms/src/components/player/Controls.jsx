'use client';

import { Captions, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { cx } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import SeekBar from './SeekBar';
import { formatTime } from './time';
import { s } from './strings';

function ControlButton({ label, pressed, disabled, onClick, children }) {
    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={pressed}
            disabled={disabled || undefined}
            onClick={onClick}
            className={cx(
                'relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-control-sm text-on-inverse',
                pressed ? 'bg-on-inverse/20' : 'ui-hover:bg-on-inverse/10',
                'disabled:cursor-not-allowed disabled:opacity-40',
                'outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-0 ui-focus-visible:outline-on-inverse',
                colorTransition,
            )}
        >
            {children}
        </button>
    );
}

/**
 * The dark bar under the video (158:6600): seek bar, then
 * play/pause · volume · time ··· captions · full screen.
 * Every action here also has a keyboard key on the player, never only a key.
 */
export default function Controls({
    playing, muted, time, duration, allowed, notice, captions, hasCaptions, fullscreen, disabled,
    onTogglePlay, onToggleMute, onSeek, onToggleCaptions, onToggleFullscreen,
}) {
    return (
        <div className="flex flex-col gap-1.5 bg-ink px-3 pb-2.5 pt-1.5 sm:px-4">
            <SeekBar time={time} duration={duration} allowed={allowed} notice={notice} onSeek={onSeek} disabled={disabled} />
            <div className="flex items-center gap-1 sm:gap-3">
                <ControlButton label={playing ? s.pause : s.play} disabled={disabled} onClick={onTogglePlay}>
                    {playing ? <Pause aria-hidden="true" size={22} /> : <Play aria-hidden="true" size={22} />}
                </ControlButton>
                <ControlButton label={muted ? s.unmute : s.mute} disabled={disabled} onClick={onToggleMute}>
                    {muted ? <VolumeX aria-hidden="true" size={22} /> : <Volume2 aria-hidden="true" size={22} />}
                </ControlButton>
                <p className="m-0 ml-1 whitespace-nowrap font-code text-caption font-medium text-on-inverse tabular-nums">
                    {s.timeOf(formatTime(time), formatTime(duration))}
                </p>
                <span className="min-w-0 flex-1" />
                <ControlButton
                    label={hasCaptions ? (captions ? s.captionsOff : s.captionsOn) : s.captionsNone}
                    pressed={hasCaptions ? captions : undefined}
                    disabled={!hasCaptions}
                    onClick={onToggleCaptions}
                >
                    <Captions aria-hidden="true" size={22} />
                </ControlButton>
                <ControlButton label={fullscreen ? s.exitFullscreen : s.fullscreen} onClick={onToggleFullscreen}>
                    {fullscreen ? <Minimize aria-hidden="true" size={22} /> : <Maximize aria-hidden="true" size={22} />}
                </ControlButton>
            </div>
        </div>
    );
}
