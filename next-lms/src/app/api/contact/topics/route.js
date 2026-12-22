import { NextResponse } from 'next/server';

const TOPICS = [{ id: 'general', label: 'สอบถามข้อมูลทั่วไป' }, { id: 'organization', label: 'สนใจใช้งานระบบในองค์กร' }, { id: 'technical', label: 'ปัญหาทางเทคนิค' }, { id: 'certificate', label: 'ใบประกาศนียบัตร' }, { id: 'pdpa', label: 'ขอลบข้อมูลส่วนบุคคล (PDPA)' }];

export function GET(request) {
    const selected = String(new URL(request.url).searchParams.get('topic') || '').trim();
    return NextResponse.json({ topics: TOPICS.map((topic) => ({ ...topic, selected: topic.id === selected })) });
}
