// /courses/[id] body (Figma B1.3 430:12325). Server component: loads the
// learner-specific data, then lays out the left column, the sticky enrol
// card and the related-courses band.

import AssistantButton from './AssistantButton';
import EnrolCard from './EnrolCard';
import ReviewsBlock from './ReviewsBlock';
import { loadCourseDetail } from './data';
import { Curriculum, DetailBreadcrumb, Faq, Hero, Instructors, Outcomes, PathTimeline, Related } from './sections';
import { learnHref, normaliseEnrollmentStatus } from './state';

export default async function CourseDetailView({ course: baseCourse, autoEnrol = false }) {
    const data = await loadCourseDetail(baseCourse);
    const { course, rounds, enrollment, viewer } = data;
    const status = normaliseEnrollmentStatus(enrollment?.status);
    const hasAccess = status === 'active' || status === 'completed';
    const expired = status === 'active' && enrollment?.learningEndAt && new Date(enrollment.learningEndAt) < new Date(data.now);
    const notStarted = status === 'active' && enrollment?.learningStartAt && new Date(enrollment.learningStartAt) > new Date(data.now);

    return (
        <>
            <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 xl:px-0">
                <div className="py-3">
                    <DetailBreadcrumb course={course} />
                </div>
                <div className="grid grid-cols-1 gap-x-14 pt-4 lg:grid-cols-[minmax(0,1fr)_384px]">
                    <div className="min-w-0 lg:col-start-1 lg:row-start-1">
                        <Hero course={course} />
                    </div>
                    <aside aria-label={course.title} className="mt-8 min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0">
                        <div className="lg:sticky lg:top-[92px]">
                            <EnrolCard
                                course={course}
                                rounds={rounds}
                                enrollment={enrollment}
                                enrollmentError={data.enrollmentError}
                                missingPrerequisites={data.missingPrerequisites}
                                viewer={viewer}
                                now={data.now}
                                autoEnrol={autoEnrol}
                            />
                        </div>
                    </aside>
                    <div className="min-w-0 pb-6 lg:col-start-1 lg:row-start-2">
                        <Outcomes course={course} />
                        <Curriculum course={course} unlocked={hasAccess && !expired && !notStarted} />
                        <PathTimeline path={data.path} courseId={course.id} />
                        <Instructors course={course} courseCount={data.instructorCourseCount} />
                        <ReviewsBlock
                            course={course}
                            reviews={data.reviews}
                            error={data.reviewsError}
                            viewer={viewer}
                            enrollmentStatus={status}
                        />
                        <Faq course={course} rounds={rounds} />
                    </div>
                </div>
            </div>
            <Related courses={data.related} />
            {hasAccess && !expired && course.isMedia ? <AssistantButton href={learnHref(course)} /> : null}
        </>
    );
}
