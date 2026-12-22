'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Field, Input, Select, buttonClasses, useToast } from '@/components/ui';
import { FormCard } from '@/components/admin/common/FormCard';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, createPackage, listCourses } from './api';
import { LIMITS } from './blocks';
import { lp } from './strings';

/**
 * "สร้างบทเรียนใหม่": the API needs a title and a course before pages can be
 * added, so this full page asks for both, then opens the editor (P2).
 */
export default function PackageCreate({ user }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [title, setTitle] = useState('');
    const [courseId, setCourseId] = useState('');
    const [courses, setCourses] = useState({ status: 'loading', options: [] });
    const [errors, setErrors] = useState({});
    const [pending, setPending] = useState(false);

    useEffect(() => {
        listCourses().then((result) => {
            if (check(result)) return;
            if (result.ok && Array.isArray(result.data?.courses)) setCourses({ status: 'ready', options: result.data.courses.map((c) => ({ value: String(c.id), label: String(c.title || `#${c.id}`) })) });
            else setCourses({ status: 'error', options: [] });
        });
    }, [check]);

    async function submit(event) {
        event.preventDefault();
        if (pending) return;
        const found = {};
        if (!title.trim()) found.title = lp.lessonNameRequired;
        else if (title.trim().length > LIMITS.title) found.title = lp.tooLong(LIMITS.title);
        if (!courseId) found.course = lp.courseRequired;
        setErrors(found);
        if (Object.keys(found).length) return;
        setPending(true);
        const result = await createPackage({ title: title.trim(), courseId: Number(courseId) });
        setPending(false);
        if (check(result)) return;
        if (!result.ok) {
            toast.error(result.error?.message || lp.failed);
            return;
        }
        toast.success(lp.created);
        router.replace(ROUTES.edit(result.data.package.id));
    }

    return (
        <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={<Breadcrumb items={[{ label: lp.pageTitle, href: ROUTES.list }]} />} title={lp.newTitle}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <FormCard title={lp.newCard}>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Field label={lp.lessonName} required error={errors.title}>
                            <Input value={title} maxLength={LIMITS.title} onChange={(event) => setTitle(event.target.value)} disabled={pending} />
                        </Field>
                        <Field label={lp.course} required error={errors.course || (courses.status === 'error' ? lp.courseLoadError : undefined)}>
                            <Select options={courses.options} value={courseId} onChange={setCourseId} disabled={pending || courses.status !== 'ready'} />
                        </Field>
                    </div>
                </FormCard>
                <div className="flex justify-end gap-3 max-sm:[&>*]:flex-1">
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary' })}>
                        {lp.cancel}
                    </Link>
                    <Button type="submit" loading={pending}>
                        {lp.createSubmit}
                    </Button>
                </div>
            </form>
            {session.dialog}
        </AdminShell>
    );
}
