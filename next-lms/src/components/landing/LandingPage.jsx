import CoursesSection from './CoursesSection';
import Hero from './Hero';
import LandingShell from './LandingShell';
import PathsSection from './PathsSection';
import { InstructorsSection, ReviewsSection } from './PeopleSections';
import { AssessmentBand, CtaBand, FaqSection, GoalsSection, StepsSection } from './StaticSections';
import VerifySection from './VerifySection';

/**
 * Public landing, Figma B0.1 (402:11179), top to bottom. Fixed copy renders
 * at once; each data section streams in behind its own skeleton, so a slow
 * or failing source never blocks the hero or the AI finder.
 */
export default function LandingPage({ user = null }) {
    return (
        <LandingShell user={user}>
            <Hero />
            <GoalsSection />
            <CoursesSection />
            <PathsSection />
            <StepsSection />
            <AssessmentBand />
            <InstructorsSection />
            <ReviewsSection />
            <VerifySection />
            <FaqSection />
            <CtaBand />
        </LandingShell>
    );
}
