'use client';

import { useState } from 'react';
import { CircleCheck, CircleX, Upload } from 'lucide-react';
import { ConfirmDialog, Field, Input, Select, cx, useToast } from '@/components/ui';
import { publishPackage, updatePackage } from './api';
import { LIMITS, groupChecks, localChecks } from './blocks';
import { lp } from './strings';

/**
 * P3.1 (Figma 344:29345): name, course and the pre-publish checklist. Unsaved
 * pages are saved first; the server then validates. A 422 replaces the local
 * checklist with the server's own result (has_pages, page_*_content, page_*_quiz).
 * `republish`: a published package with draft edits ("เผยแพร่การแก้ไข").
 */
export default function PublishDialog({ open, republish = false, packageId, meta, courses, pageCount, questionCount, check, saveAll, dirty, localPages, onClose, onPublished }) {
    if (!open) return null;
    return <Body {...{ republish, packageId, meta, courses, pageCount, questionCount, check, saveAll, dirty, localPages, onClose, onPublished }} />;
}

function Body({ republish, packageId, meta, courses, pageCount, questionCount, check, saveAll, dirty, localPages, onClose, onPublished }) {
    const toast = useToast();
    const [name, setName] = useState(meta.title);
    const [courseId, setCourseId] = useState(meta.courseId);
    const [error, setError] = useState(null);
    const [server, setServer] = useState(null);
    const rows = server || groupChecks(localChecks(localPages));
    const options = courses.some((c) => c.value === courseId) ? courses : [{ value: courseId, label: lp.courseFallback(courseId) }, ...courses];

    async function confirm() {
        const title = name.trim();
        if (!title) return setError(lp.lessonNameRequired);
        if (title.length > LIMITS.title) return setError(lp.tooLong(LIMITS.title));
        if (dirty && !(await saveAll())) return undefined;
        if (title !== meta.title || courseId !== meta.courseId) {
            const patched = await updatePackage(packageId, { title, courseId: Number(courseId) });
            if (check(patched)) return undefined;
            if (!patched.ok) {
                toast.error(patched.error?.message || lp.failed);
                return undefined;
            }
        }
        const result = await publishPackage(packageId);
        if (check(result)) return undefined;
        if (!result.ok) {
            const checklist = result.data?.error?.checklist;
            if (Array.isArray(checklist)) setServer(groupChecks(checklist));
            toast.error(result.error?.message || lp.notReady);
            return undefined;
        }
        if (Array.isArray(result.data?.checklist)) setServer(groupChecks(result.data.checklist));
        onPublished({ title, courseId, status: 'published' });
        return undefined;
    }

    return (
        <ConfirmDialog
            open
            size="md"
            icon={Upload}
            title={republish ? lp.republishTitle : lp.publishTitle}
            details={[
                { label: lp.publishLesson, value: meta.title },
                { label: lp.publishCount, value: lp.publishCountValue(pageCount, questionCount) },
            ]}
            confirmLabel={republish ? lp.republish : lp.publishConfirm}
            onCancel={onClose}
            onConfirm={confirm}
        >
            <div className="flex flex-col gap-4 pt-1">
                <Field label={lp.packageName} required error={error}>
                    <Input
                        value={name}
                        maxLength={LIMITS.title}
                        onChange={(event) => {
                            setName(event.target.value);
                            setError(null);
                        }}
                    />
                </Field>
                <Field label={lp.attachCourse}>
                    <Select options={options} value={courseId} onChange={setCourseId} />
                </Field>
                <div className="flex flex-col gap-2">
                    <p className="m-0 text-body-sm text-ink-2">{lp.checklistHeading}</p>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-live="polite">
                        {rows.map((row) => (
                            <li key={row.key} className={cx('flex items-center gap-2 text-body', row.valid ? 'text-ink' : 'text-danger-ink')}>
                                {row.valid ? <CircleCheck aria-hidden="true" size={18} className="shrink-0 text-success" /> : <CircleX aria-hidden="true" size={18} className="shrink-0 text-danger" />}
                                <span>{lp.checks[row.key]}</span>
                                <span className="sr-only">{row.valid ? lp.checkPass : lp.checkFail}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </ConfirmDialog>
    );
}
