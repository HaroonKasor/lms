'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Next-clip countdown (B3.4). Ticks once per second while `active`;
 * calls `onDone` once at zero. Turning `active` off cancels it, and turning
 * it on again starts from `seconds`.
 * There is no animation here — reduced motion only changes how the ring is
 * drawn, the timer itself always runs.
 */
export default function useCountdown({ active, seconds = 5, onDone }) {
    const [run, setRun] = useState({ active, elapsed: 0 });
    const doneRef = useRef(onDone);

    // Restart from full whenever the countdown is switched on or off.
    if (run.active !== active) setRun({ active, elapsed: 0 });

    useEffect(() => {
        doneRef.current = onDone;
    }, [onDone]);

    useEffect(() => {
        if (!active) return undefined;
        let elapsed = 0;
        const timer = setInterval(() => {
            elapsed += 1;
            setRun((prev) => ({ ...prev, elapsed }));
            if (elapsed >= seconds) {
                clearInterval(timer);
                doneRef.current?.();
            }
        }, 1000);
        return () => clearInterval(timer);
    }, [active, seconds]);

    return Math.max(0, seconds - (run.active === active ? run.elapsed : 0));
}
