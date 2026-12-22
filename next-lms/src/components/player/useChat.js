'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import { apiFetch } from '@/lib/client/apiFetch';
import { chatReducer, classifyChatResult, historyFor, initialChat, questionWithPosition } from './chat';

/**
 * Chat state for the AI tab, kept above the tab panel so switching tabs keeps
 * the conversation. `getContext()` returns { context, duration, time, line }
 * at the moment a question is sent.
 */
export default function useChat(getContext) {
    const [state, dispatch] = useReducer(chatReducer, initialChat);
    const contextRef = useRef(getContext);

    useEffect(() => {
        contextRef.current = getContext;
    }, [getContext]);

    // One request per "thinking" phase; leaving the page aborts it.
    const pendingId = state.status === 'thinking' ? state.pending?.id : null;
    const messages = state.messages;
    useEffect(() => {
        if (!pendingId) return undefined;
        const controller = new AbortController();
        const { context, duration } = contextRef.current?.() || {};
        apiFetch('/api/chat', {
            method: 'POST',
            body: { messages: historyFor(messages), context },
            signal: controller.signal,
        }).then((result) => {
            dispatch({ type: 'resolve', id: pendingId, outcome: classifyChatResult(result), duration });
        });
        return () => controller.abort();
        // A new request only for a new question or a retry, not for every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingId, state.status]);

    const cooling = state.status === 'rateLimited' && !state.notice?.cooled ? state.notice?.seconds : null;
    useEffect(() => {
        if (!cooling) return undefined;
        const timer = setTimeout(() => dispatch({ type: 'cooled' }), cooling * 1000);
        return () => clearTimeout(timer);
    }, [cooling]);

    const send = useCallback((text) => {
        const { time, line } = contextRef.current?.() || {};
        const question = String(text || '').trim();
        dispatch({ type: 'send', text: question, sent: questionWithPosition(question, { time, line }) });
    }, []);

    const retry = useCallback(() => dispatch({ type: 'retry' }), []);

    return { ...state, send, retry };
}
