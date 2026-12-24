import { toAssessmentId } from '@/lib/assessment/scoring';

export class AssessmentAnswerError extends Error {
    constructor(message = 'Answers are invalid') {
        super(message);
        this.code = 'INVALID_ANSWERS';
    }
}

/** Validate that answers belong to active questions and their local options. */
export function validateAssessmentAnswers(assessment, answers) {
    if (!Array.isArray(answers)) {
        throw new AssessmentAnswerError();
    }

    const questionsById = new Map(
        (assessment?.questions || []).map((question) => [String(question.id), question])
    );
    const answeredQuestionIds = new Set();
    const normalizedAnswers = [];

    for (const answer of answers) {
        const questionId = toAssessmentId(answer?.questionId);
        const optionId = toAssessmentId(answer?.optionId);
        const question = questionsById.get(String(questionId));

        if (!questionId || !optionId || !question || question.isActive === false) {
            throw new AssessmentAnswerError();
        }
        if (answeredQuestionIds.has(String(questionId))) {
            throw new AssessmentAnswerError();
        }
        const optionExists = (question.options || []).some((option) => String(option.id) === String(optionId));
        if (!optionExists) {
            throw new AssessmentAnswerError();
        }

        answeredQuestionIds.add(String(questionId));
        normalizedAnswers.push({ questionId, optionId });
    }

    return normalizedAnswers;
}

/** Validate a complete draft before it can become public. */
export function validateAssessmentForPublish(assessment) {
    const errors = [];
    const warnings = [];
    const activeQuestions = (assessment?.questions || []).filter((question) => question.isActive !== false);

    const skills = assessment?.skills || [];
    if (skills.length === 0) errors.push('แบบประเมินต้องมีอย่างน้อย 1 ทักษะ');

    for (const skill of skills) {
        const questions = activeQuestions.filter((question) => String(question.skillId) === String(skill.id));
        if (questions.length < 3) {
            errors.push(`ทักษะ "${skill.name}" ต้องมีคำถามที่เปิดใช้งานอย่างน้อย 3 ข้อ`);
        }

        const hasZeroRule = (assessment?.levelRules || []).some((rule) => (
            String(rule.skillId) === String(skill.id) && Number(rule.minPercent) === 0
        ));
        if (!hasZeroRule) {
            errors.push(`ทักษะ "${skill.name}" ต้องมีเกณฑ์ระดับที่ 0%`);
        }

        for (const level of ['beginner', 'intermediate', 'advanced']) {
            const hasRecommendation = (assessment?.recommendations || []).some((recommendation) => (
                String(recommendation.skillId) === String(skill.id) && recommendation.level === level
            ));
            if (!hasRecommendation) {
                warnings.push(`ทักษะ "${skill.name}" ระดับ ${level} จะใช้คำแนะนำเริ่มต้น`);
            }
        }
    }

    for (const question of activeQuestions) {
        const options = Array.isArray(question.options) ? question.options : [];
        if (options.length < 2 || options.length > 6) {
            errors.push(`คำถาม "${question.text}" ต้องมีตัวเลือก 2–6 ตัวเลือก`);
            continue;
        }
        if (!options.some((option) => Number(option.points) === 3)) {
            errors.push(`คำถาม "${question.text}" ต้องมีตัวเลือกที่ได้คะแนนสูงสุด 3 คะแนน`);
        }
    }

    return { valid: errors.length === 0, errors, warnings };
}
