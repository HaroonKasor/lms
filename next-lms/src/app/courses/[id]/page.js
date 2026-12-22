import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import CourseDetailView from '@/components/course-detail/CourseDetailView';
import DetailError from '@/components/course-detail/DetailError';
import DetailShell from '@/components/course-detail/DetailShell';
import DetailSkeleton from '@/components/course-detail/DetailSkeleton';
import { getViewer, loadCourse, parseCourseId, readEnrolmentFacts } from '@/components/course-detail/data';
import { plainText } from '@/components/course-detail/format';
import { courseJsonLd, serializeJsonLd, siteOrigin } from '@/components/course-detail/jsonLd';
import { s } from '@/components/course-detail/strings';

// B1.3 course detail (Figma 430:12325 + B1.3a–h, B1.4, B1.6, B2.4, B5.2–5.4).
// Public page. The course is read first so an unknown, private or deleted
// course gets the global 404 before anything streams; the learner-specific
// card, reviews and related courses stream in behind the B1.3h skeleton.

export async function generateMetadata({ params }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const result = await loadCourse(id);
    if (result.status === 'notFound') notFound();
    if (result.status !== 'ok') return { title: `${s.allCourses} · ${s.pageTitleSuffix}`, robots: { index: false } };
    const { course } = result;
    const origin = siteOrigin();
    let cover = null;
    try {
        cover = (await readEnrolmentFacts(id))?.coverUrl || null;
    } catch {
        cover = null;
    }
    const absoluteCover = cover && /^https?:\/\//i.test(cover) ? cover : cover && origin && cover.startsWith('/') && !cover.startsWith('//') ? `${origin}${cover}` : null;
    const description = plainText(course.outcomeLine || course.description, 160);
    return {
        title: `${course.title} · ${s.pageTitleSuffix}`,
        description,
        ...(origin ? { alternates: { canonical: `${origin}/courses/${id}` } } : {}),
        openGraph: {
            type: 'website',
            title: course.title,
            description,
            ...(absoluteCover ? { images: [{ url: absoluteCover, alt: course.title }] } : {}),
        },
    };
}

export default async function CourseDetailPage({ params, searchParams }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const result = await loadCourse(id);
    if (result.status === 'notFound') notFound();
    const viewer = await getViewer();

    if (result.status !== 'ok') {
        return (
            <DetailShell user={viewer}>
                <DetailError />
            </DetailShell>
        );
    }

    const query = await searchParams;
    const autoEnrol = query?.enroll === '1';
    return (
        <DetailShell user={viewer}>
            <script
                type="application/ld+json"
                // Escaped by serializeJsonLd: "<", ">", "&", U+2028/9.
                dangerouslySetInnerHTML={{ __html: serializeJsonLd(courseJsonLd(result.course, { siteUrl: siteOrigin() })) }}
            />
            <Suspense fallback={<DetailSkeleton course={result.course} />}>
                <CourseDetailView course={result.course} autoEnrol={autoEnrol} />
            </Suspense>
        </DetailShell>
    );
}
