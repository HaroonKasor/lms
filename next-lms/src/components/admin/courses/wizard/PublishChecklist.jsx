'use client';

import { CircleCheck, Send, TriangleAlert } from 'lucide-react';
import { ConfirmDialog, cx } from '@/components/ui';
import { assessmentCount } from '../form';
import { openPublicRounds } from '../rows';
import { c } from '../strings';

/**
 * Confirm before a course goes live (status → เปิดใช้งาน). By the time it
 * opens, every required field has passed the client checks; the list shows
 * what will be published and calls out what still keeps learners from seeing
 * the course (no open public round, or hidden).
 */
export function buildChecklist(form, course, now = new Date()) {
    const rounds = openPublicRounds(course, now);
    const items = [
        { key: 'basics', ok: true, label: c.checkBasics },
        { key: 'content', ok: true, label: c.checkContent },
        { key: 'assessment', ok: true, label: c.checkAssessment(assessmentCount(form)) },
        { key: 'publishing', ok: true, label: c.checkPublishing },
        { key: 'certificate', ok: true, label: c.checkCertificate(form.type !== 'EXAM' && form.publishing.certificate === 'issue') },
        rounds > 0 ? { key: 'rounds', ok: true, label: c.checkRoundsOpen(rounds) } : { key: 'rounds', ok: false, label: c.checkRoundsNone },
    ];
    if (form.publishing.visibility === 'hidden') items.push({ key: 'hidden', ok: false, label: c.checkHidden });
    return items;
}

export default function PublishChecklist({ open, form, course, onCancel, onConfirm }) {
    const items = open ? buildChecklist(form, course) : [];
    return (
        <ConfirmDialog
            open={open}
            icon={Send}
            title={c.publishTitle}
            details={[
                { label: c.deleteCourse, value: `${form.courseCode.trim()} · ${form.title.trim()}` },
                { label: c.pubVisibility, value: form.publishing.visibility === 'public' ? c.optPublic : c.optHidden },
                { label: c.pubApproval, value: form.publishing.approval === 'admin' ? c.optAdmin : c.optAuto },
            ]}
            confirmLabel={c.publishConfirm}
            onCancel={onCancel}
            onConfirm={onConfirm}
        >
            <ul aria-label={c.checklistLabel} className="m-0 flex list-none flex-col gap-2 p-0">
                {items.map((item) => (
                    <li key={item.key} className={cx('flex items-start gap-2.5 text-body', item.ok ? 'text-ink' : 'text-warn-ink')}>
                        {item.ok ? (
                            <CircleCheck aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-success" />
                        ) : (
                            <TriangleAlert aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-warn-icon" />
                        )}
                        <span className="sr-only">{item.ok ? c.passed : c.attention}: </span>
                        <span className="min-w-0">{item.label}</span>
                    </li>
                ))}
            </ul>
        </ConfirmDialog>
    );
}
