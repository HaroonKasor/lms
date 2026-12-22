const GRACE_MS = 30_000;

/** Returns the number of remaining attempts, or null when attempts are unlimited. */
export function attemptsLeft(maxAttempts, attemptsUsed) {
  if (maxAttempts == null) return null;
  return Math.max(0, Number(maxAttempts) - Number(attemptsUsed || 0));
}

/** Returns whether another quiz attempt can be submitted. */
export function canSubmitAttempt(maxAttempts, attemptsUsed) {
  return maxAttempts == null || Number(attemptsUsed || 0) < Number(maxAttempts);
}

/** Returns whether the answer arrived after the quiz time limit and grace period. */
export function isAttemptTimedOut(startedAt, timeLimitMin, now = new Date()) {
  if (!startedAt || !timeLimitMin) return false;
  const deadline =
    new Date(startedAt).getTime() + Number(timeLimitMin) * 60_000 + GRACE_MS;
  return Number.isFinite(deadline) && now.getTime() > deadline;
}

export { GRACE_MS };

/**
 * Legacy QuizQuestion choices come in two shapes: plain strings (option id =
 * index "0", "1", …) or objects {id, text} (letter ids such as "a"). The key
 * (correct_answer_ids) may name an option id or an index. Normalise both to
 * { options: [{id, text}], correct: [option ids] }.
 */
export function normalizeLegacyChoices(choicesJson, correctAnswerIds) {
  const choices = Array.isArray(choicesJson) ? choicesJson : [];
  const options = choices.map((choice, index) => {
    if (choice && typeof choice === "object") {
      const id = choice.id === undefined || choice.id === null || choice.id === "" ? String(index) : String(choice.id);
      return { id, text: String(choice.text ?? choice.label ?? "") };
    }
    return { id: String(index), text: String(choice ?? "") };
  });
  const correct = [];
  for (const raw of Array.isArray(correctAnswerIds) ? correctAnswerIds : []) {
    const id = legacyOptionId(options, raw);
    if (id !== null && !correct.includes(id)) correct.push(id);
  }
  return { options, correct };
}

/** A learner/key value (option id, or numeric index) → the option id, or null. */
export function legacyOptionId(options, value) {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value);
  if (options.some((option) => option.id === text)) return text;
  if (/^\d+$/.test(text) && Number(text) < options.length) return options[Number(text)].id;
  return null;
}
