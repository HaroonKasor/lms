/** Return a JSON-safe positive integer ID, or null. */
export function toAssessmentId(value) {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
    return parsed;
}

/** Select the highest level rule that a percentage meets. */
export function selectAssessmentLevel(rules = [], percent = 0) {
    const matchingRules = rules
        .filter((rule) => Number(rule?.minPercent) <= percent)
        .sort((left, right) => Number(right.minPercent) - Number(left.minPercent));

    return matchingRules[0]?.level || 'beginner';
}

/** Score every assessment skill from server-side question and option data. */
export function scoreAssessment(assessment, answers = []) {
    const answerByQuestionId = new Map(
        answers.map((answer) => [String(answer.questionId), String(answer.optionId)])
    );
    const rulesBySkillId = new Map();

    for (const rule of assessment?.levelRules || []) {
        const key = String(rule.skillId);
        const rules = rulesBySkillId.get(key) || [];
        rules.push(rule);
        rulesBySkillId.set(key, rules);
    }

    return (assessment?.skills || [])
        .slice()
        .sort((left, right) => Number(left.sortOrder) - Number(right.sortOrder))
        .map((skill) => {
            const questions = (assessment?.questions || []).filter(
                (question) => String(question.skillId) === String(skill.id) && question.isActive !== false
            );
            let points = 0;
            let maximumPoints = 0;

            for (const question of questions) {
                const options = Array.isArray(question.options) ? question.options : [];
                const maxForQuestion = options.reduce(
                    (maximum, option) => Math.max(maximum, Number(option.points) || 0),
                    0
                );
                maximumPoints += maxForQuestion;
                const selectedOptionId = answerByQuestionId.get(String(question.id));
                const selectedOption = options.find((option) => String(option.id) === selectedOptionId);
                points += Number(selectedOption?.points) || 0;
            }

            const percent = maximumPoints > 0 ? Math.round((points / maximumPoints) * 100) : 0;
            return {
                skillId: toAssessmentId(skill.id),
                percent,
                level: selectAssessmentLevel(rulesBySkillId.get(String(skill.id)) || [], percent),
                sortOrder: Number(skill.sortOrder) || 0,
            };
        });
}

/** Pick the lowest scoring skill, resolving equal scores by skill order. */
export function pickLowestSkill(skillScores = []) {
    return skillScores
        .slice()
        .sort((left, right) => {
            if (left.percent !== right.percent) return left.percent - right.percent;
            return left.sortOrder - right.sortOrder;
        })[0] || null;
}

/** Find the configured recommendation for the lowest-scoring skill. */
export function selectAssessmentRecommendation(assessment, skillScores = []) {
    const lowestSkill = pickLowestSkill(skillScores);
    if (!lowestSkill) return { lowestSkill: null, recommendation: null };

    const recommendation = (assessment?.recommendations || [])
        .filter((item) => (
            String(item.skillId) === String(lowestSkill.skillId)
            && item.level === lowestSkill.level
        ))
        .sort((left, right) => Number(left.priority) - Number(right.priority))[0] || null;

    return { lowestSkill, recommendation };
}
