/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }), usePathname: () => '/instructors/4' }));
jest.mock('@/app/api/instructors/[id]/route', () => ({ GET: jest.fn() }));
jest.mock('@/components/catalog/catalogData', () => ({ getPublicCards: jest.fn(async () => []) }));
import InstructorProfile from './InstructorProfile';
import { toProfile } from './instructorData';

const BODY = { id: 4, name: 'อาจารย์ สาธิต', avatar: null, bio: 'สอน Excel\nมา 8 ปี', expertise: ['Excel', 'Sheets'], headline: 'วิทยากร', courses: [{ id: 12, title: 'Excel', level: 'beginner', estimatedMinutes: 90 }], courseCount: 1, learnerCount: 2860 };


describe('InstructorProfile (B9.1)', () => {
    it('shows name, stats, expertise and course cards', () => {
        render(<InstructorProfile profile={toProfile(BODY, [])} />);
        expect(screen.getByRole('heading', { level: 1, name: 'อาจารย์ สาธิต' })).toBeInTheDocument();
        expect(screen.getByText('2,860')).toBeInTheDocument();
        expect(screen.getByRole('list', { name: 'ความเชี่ยวชาญ' })).toHaveTextContent('Excel');
        expect(screen.getByRole('link', { name: /Excel/ })).toHaveAttribute('href', '/courses/12');
        expect(screen.getByRole('link', { name: 'ผู้สอน' })).toHaveAttribute('href', '/search?type=instructors');
    });

    it('empty course list state', () => {
        render(<InstructorProfile profile={toProfile({ ...BODY, courses: [] }, [])} />);
        expect(screen.getByText('ยังไม่มีคอร์สที่เปิดให้เรียน')).toBeInTheDocument();
    });

    it('bio and names are text, never HTML', () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        render(<InstructorProfile profile={toProfile({ ...BODY, name: evil, bio: evil, headline: evil, expertise: [evil] }, [])} />);
        expect(document.querySelector('img[onerror]')).toBeNull();
        expect(window.__pwned).toBeUndefined();
    });
});
