'use client';

import { useCallback, useEffect, useState } from 'react';
import { CertificateCard, ContinueCard, CourseCard, EmptyState, ErrorState, PathCard, Skeleton } from '@/components/ui';
import { Group, Section } from './parts';
import { copy0c as c, fallbackCourses, sampleCertificates, samplePaths, sampleStates } from './demo0c';

const GRID = 'grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]';

function useCatalogue() {
    const [state, setState] = useState({ status: 'loading', items: [], error: null });
    const load = useCallback(() => {
        const controller = new AbortController();
        fetch('/api/catalog/courses?pageSize=4', { signal: controller.signal, headers: { Accept: 'application/json' } })
            .then(async (res) => {
                const body = await res.json().catch(() => null);
                if (!res.ok) {
                    // Coded and legacy error shapes (docs/specs/api-errors.md).
                    const message = typeof body?.error === 'string' ? body.error : body?.error?.message;
                    throw new Error(message || `HTTP ${res.status}`);
                }
                setState({ status: 'ready', items: Array.isArray(body?.items) ? body.items : [], error: null });
            })
            .catch((error) => {
                if (error.name === 'AbortError') return;
                setState({ status: 'error', items: [], error: error.message });
            });
        return controller;
    }, []);

    useEffect(() => {
        const controller = load();
        return () => controller.abort();
    }, [load]);

    const retry = () => {
        setState({ status: 'loading', items: [], error: null });
        load();
    };
    return { ...state, retry };
}

export default function CardsPreview() {
    const api = useCatalogue();
    const base = api.items[0] || fallbackCourses[0];

    return (
        <Section id="sec-cards" title={c.cards}>
            <Group title={c.apiRow}>
                {api.status === 'loading' ? (
                    <div className={GRID} aria-busy="true">
                        {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="flex flex-col gap-3 rounded-control-sm border border-line p-3">
                                <Skeleton height={140} rounded="rounded-control-sm" />
                                <Skeleton width="40%" />
                                <Skeleton width="80%" height={18} />
                            </div>
                        ))}
                    </div>
                ) : api.status === 'error' ? (
                    <ErrorState title={c.apiError} message={api.error} onRetry={api.retry} />
                ) : api.items.length === 0 ? (
                    <EmptyState title={c.apiEmpty} />
                ) : (
                    <div className={GRID}>
                        {api.items.map((course, i) => (
                            <CourseCard key={course.id} course={course} priority={i === 0} />
                        ))}
                    </div>
                )}
            </Group>

            <Group title={c.states}>
                <div className={GRID}>
                    {sampleStates(base).map((s) => (
                        <div key={s.key} className="flex min-w-0 flex-col gap-2">
                            <span className="text-caption text-ink-3">{s.label}</span>
                            <CourseCard {...s.props} />
                        </div>
                    ))}
                </div>
            </Group>

            <Group title={c.continueTitle}>
                <ContinueCard
                    course={base}
                    progress={{ percent: 42 }}
                    nextLesson={{ label: 'คลิป 4 จาก 9 · วิธีใช้ IF ซ้อนกัน' }}
                    remaining={{ lessons: 5, minutes: 48 }}
                />
            </Group>

            <Group title={c.paths}>
                <div className={GRID}>
                    {samplePaths.map((p) => (
                        <PathCard key={p.id} path={p} />
                    ))}
                </div>
            </Group>

            <Group title={c.certificates}>
                <div className={GRID}>
                    {sampleCertificates.map((cert) => (
                        <CertificateCard key={cert.code} certificate={cert} />
                    ))}
                </div>
            </Group>
        </Section>
    );
}
