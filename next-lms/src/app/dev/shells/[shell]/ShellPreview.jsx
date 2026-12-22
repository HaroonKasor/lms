'use client';

import { useState } from 'react';
import { Bookmark, ChevronLeft, ChevronRight, Expand, List, MessageCircle, Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { Breadcrumb, Button, ProgressBar, Skeleton } from '@/components/ui';
import { AdminShell, BrandLoader, CookieBar, LearnerShell, PlayerShell, PublicShell, ReaderShell } from '@/components/shells';

// Sample people and copy for the /dev/shells previews only.
const learner = { id: 1, username: 'napatsorn', fullName: 'นภัสสร มีสุข', role: 'learner', avatar: null };
const admin = { id: 2, username: 'somsri', fullName: 'สมศรี มั่นคง', role: 'admin', avatar: null };
const instructor = { id: 3, username: 'teacher', fullName: 'ครูเอ ใจดี', role: 'instructor', avatar: null };

function Placeholder({ rows = 3 }) {
    return (
        <div className="flex flex-col gap-4">
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-elev-xs">
                    <Skeleton width="30%" height={18} />
                    <Skeleton width="90%" />
                    <Skeleton width="70%" />
                </div>
            ))}
        </div>
    );
}

function PageBody({ title }) {
    return (
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-8 sm:px-6 lg:px-10">
            <h1 className="m-0 text-h2 text-ink">{title}</h1>
            <Placeholder />
        </div>
    );
}

export default function ShellPreview({ shell }) {
    const [cookie, setCookie] = useState(true);

    switch (shell) {
        case 'public':
            return (
                <PublicShell activeHref="/">
                    <PageBody title="เรียนฟรี ทุกคอร์ส" />
                </PublicShell>
            );
        case 'public-user':
            return (
                <PublicShell user={learner} activeHref="/courses">
                    <PageBody title="คอร์สทั้งหมด" />
                </PublicShell>
            );
        case 'learner':
            return (
                <LearnerShell
                    user={learner}
                    unreadCount={3}
                    activeHref="/dashboard"
                    chatSlot={<Button pill size="lg" leadingIcon={MessageCircle} aria-label="ถาม AI">ถาม AI</Button>}
                >
                    <PageBody title="สวัสดี นภัสสร" />
                </LearnerShell>
            );
        case 'admin':
        case 'instructor':
            return (
                <AdminShell
                    user={shell === 'admin' ? admin : instructor}
                    activeHref="/admin-dashboard/report/learner-status"
                    unreadCount={2}
                    breadcrumb={<Breadcrumb items={[{ label: 'รายงาน', href: '/dev/shells/admin' }]} />}
                    title="รายงานสถานะผู้เรียน"
                    actions={<Button leadingIcon={Plus}>สร้างรายงาน</Button>}
                >
                    <Placeholder rows={4} />
                </AdminShell>
            );
        case 'player':
            return (
                <PlayerShell
                    backHref="/dev/shells"
                    title="Excel พื้นฐานสำหรับงานประจำวัน"
                    progress={{ done: 7, total: 12, percent: 58 }}
                    defaultTab="notes"
                    panelTabs={[
                        { value: 'lessons', label: 'บทเรียน', content: <Placeholder rows={2} /> },
                        { value: 'notes', label: 'ข้อความ', content: <Placeholder rows={2} /> },
                        { value: 'ai', label: 'ถาม AI', content: <Placeholder rows={1} /> },
                    ]}
                >
                    <div className="mx-auto flex max-w-[960px] flex-col gap-4">
                        <div className="aspect-video w-full rounded-panel bg-inverse" />
                        <p className="m-0 text-body-sm text-ink-2">คลิป 8 จาก 12</p>
                        <h2 className="m-0 text-h3 text-ink">จัดรูปแบบตามเงื่อนไข</h2>
                    </div>
                </PlayerShell>
            );
        case 'reader':
            return (
                <ReaderShell
                    backHref="/dev/shells"
                    title="คู่มือความปลอดภัยในโรงงาน"
                    toolbar={
                        <>
                            <Button variant="ghost" icon={List} aria-label="สารบัญ" className="max-sm:hidden" />
                            <Button variant="ghost" icon={ZoomOut} aria-label="ย่อ" className="max-sm:hidden" />
                            <Button variant="ghost" icon={ZoomIn} aria-label="ขยาย" className="max-sm:hidden" />
                            <Button variant="ghost" icon={Bookmark} aria-label="คั่นหน้า" />
                            <Button variant="ghost" icon={Expand} aria-label="เต็มจอ" />
                        </>
                    }
                    footer={
                        <div className="mx-auto flex max-w-[960px] items-center gap-4">
                            <span className="shrink-0 text-body-sm text-ink tabular-nums">หน้า 42 จาก 128</span>
                            <ProgressBar value={33} label="อ่านแล้ว" className="flex-1" />
                            <span className="shrink-0 text-body-sm text-ink-2">อ่านแล้ว 33%</span>
                        </div>
                    }
                >
                    <div className="flex w-full max-w-[560px] items-center gap-3">
                        <Button variant="secondary" pill icon={ChevronLeft} aria-label="หน้าก่อนหน้า" className="max-sm:hidden" />
                        <article className="flex aspect-[1/1.414] min-w-0 flex-1 flex-col gap-3 rounded-control-sm bg-surface p-6 shadow-elev-sm sm:p-8">
                            <p className="m-0 text-caption text-ink-3">บทที่ 3 · การใช้ถังดับเพลิง</p>
                            <h2 className="m-0 text-h4 text-ink">3.2 วิธีใช้งานถังดับเพลิง</h2>
                            <Skeleton width="95%" />
                            <Skeleton width="80%" />
                            <Skeleton width="88%" />
                        </article>
                        <Button variant="secondary" pill icon={ChevronRight} aria-label="หน้าถัดไป" className="max-sm:hidden" />
                    </div>
                </ReaderShell>
            );
        default:
            return (
                <div className="min-h-dvh bg-canvas font-brand">
                    <BrandLoader fullScreen={false} />
                    {cookie ? <CookieBar onSettings={() => {}} onReject={() => setCookie(false)} onAccept={() => setCookie(false)} /> : null}
                </div>
            );
    }
}
