import {
    pickLowestSkill,
    scoreAssessment,
    selectAssessmentLevel,
    selectAssessmentRecommendation,
} from './scoring';
import { validateAssessmentAnswers, validateAssessmentForPublish } from './validation';

function assessmentFixture() {
    return {
        skills: [
            { id: 1, name: 'Excel', sortOrder: 1 },
            { id: 2, name: 'Email', sortOrder: 2 },
        ],
        questions: [
            { id: 11, skillId: 1, isActive: true, text: 'Q1', options: [{ id: 111, points: 1 }, { id: 112, points: 3 }] },
            { id: 12, skillId: 1, isActive: true, text: 'Q2', options: [{ id: 121, points: 0 }, { id: 122, points: 3 }] },
            { id: 21, skillId: 2, isActive: true, text: 'Q3', options: [{ id: 211, points: 0 }, { id: 212, points: 3 }] },
        ],
        levelRules: [
            { skillId: 1, level: 'beginner', minPercent: 0 },
            { skillId: 1, level: 'intermediate', minPercent: 40 },
            { skillId: 1, level: 'advanced', minPercent: 75 },
        ],
        recommendations: [{ skillId: 1, level: 'beginner', priority: 0, courseIds: [] }],
    };
}

test('scores skipped answers as zero and rounds percentages', () => {
    const scores = scoreAssessment(assessmentFixture(), [{ questionId: 11, optionId: 111 }]);
    expect(scores).toEqual([
        { skillId: 1, percent: 17, level: 'beginner', sortOrder: 1 },
        { skillId: 2, percent: 0, level: 'beginner', sortOrder: 2 },
    ]);
});

test('selects the highest level rule whose threshold is met', () => {
    const rules = assessmentFixture().levelRules.filter((rule) => rule.skillId === 1);
    expect(selectAssessmentLevel(rules, 74)).toBe('intermediate');
    expect(selectAssessmentLevel(rules, 75)).toBe('advanced');
});

test('chooses the lowest skill and uses display order to break a tie', () => {
    const scores = [
        { skillId: 2, percent: 20, level: 'beginner', sortOrder: 2 },
        { skillId: 1, percent: 20, level: 'beginner', sortOrder: 1 },
    ];
    expect(pickLowestSkill(scores).skillId).toBe(1);
    expect(selectAssessmentRecommendation(assessmentFixture(), scores).recommendation.courseIds).toEqual([]);
});

test('falls back when the lowest skill-level has no recommendation', () => {
    const result = selectAssessmentRecommendation(assessmentFixture(), [
        { skillId: 2, percent: 0, level: 'beginner', sortOrder: 2 },
    ]);
    expect(result.recommendation).toBeNull();
});

test.each([
    [[{ questionId: 11, optionId: 212 }]],
    [[{ questionId: 99, optionId: 111 }]],
    [[{ questionId: 11, optionId: 111 }, { questionId: 11, optionId: 112 }]],
])('rejects invalid answers', (answers) => {
    expect(() => validateAssessmentAnswers(assessmentFixture(), answers)).toThrow('Answers are invalid');
});

test('rejects an inactive question', () => {
    const assessment = assessmentFixture();
    assessment.questions[0].isActive = false;
    expect(() => validateAssessmentAnswers(assessment, [{ questionId: 11, optionId: 111 }])).toThrow('Answers are invalid');
});

test('publish validation returns errors and fallback warnings', () => {
    const result = validateAssessmentForPublish(assessmentFixture());
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/คำถามที่เปิดใช้งานอย่างน้อย 3 ข้อ/);
    expect(result.errors.join(' ')).toMatch(/เกณฑ์ระดับที่ 0%/);
    expect(result.warnings.join(' ')).toMatch(/คำแนะนำเริ่มต้น/);
});

test('publish validation explains invalid option counts and missing maximum points', () => {
    const fewOptions = assessmentFixture();
    fewOptions.questions[0].options = [{ id: 111, points: 0 }];
    expect(validateAssessmentForPublish(fewOptions).errors.join(' ')).toMatch(/2–6 ตัวเลือก/);

    const noMaximum = assessmentFixture();
    noMaximum.questions[0].options = [{ id: 111, points: 0 }, { id: 112, points: 2 }];
    expect(validateAssessmentForPublish(noMaximum).errors.join(' ')).toMatch(/คะแนนสูงสุด 3 คะแนน/);
});

test('a publishable assessment must have at least one skill with real content', () => {
    expect(validateAssessmentForPublish({ skills: [], questions: [], levelRules: [] }).valid).toBe(false);
    const assessment = {
        skills: [{ id: 1, name: 'Excel' }],
        questions: [1, 2, 3].map((id) => ({
            id, skillId: 1, isActive: true, text: 'Question',
            options: [{ points: 0 }, { points: 3 }],
        })),
        levelRules: [{ skillId: 1, level: 'beginner', minPercent: 0 }],
    };
    expect(validateAssessmentForPublish(assessment).valid).toBe(true);
    assessment.questions[0].isActive = false;
    expect(validateAssessmentForPublish(assessment).valid).toBe(false);
});
