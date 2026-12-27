import type { Attempt, Quiz, QuizQuestion } from './entities.js';
import { normalizeText } from './text.js';

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

export function gradeAnswer(q: QuizQuestion, value: string): boolean {
  if (q.type !== 'typed') return value === q.answer;
  const given = normalizeText(value).replace(/^(the|a|an) /, '');
  if (!given) return false;
  return [q.answer, ...q.accepted].some((a) => {
    const want = normalizeText(a).replace(/^(the|a|an) /, '');
    if (given === want) return true;
    // Allow one slip in longer words. Numbers must be exact.
    return want.length >= 6 && !/\d/.test(want) && editDistance(given, want) <= (want.length >= 12 ? 2 : 1);
  });
}

export interface TopicScore { topic: string; correct: number; total: number }
export function scoreAttempt(quiz: Pick<Quiz, 'questions'>, attempt: Pick<Attempt, 'answers'>) {
  const topics = new Map<string, TopicScore>();
  const missed: QuizQuestion[] = [];
  let correct = 0;
  for (const q of quiz.questions) {
    const ok = attempt.answers[q.id]?.correct ?? false;
    const name = q.topic || 'General';
    const t = topics.get(name) ?? { topic: name, correct: 0, total: 0 };
    t.total++;
    if (ok) { t.correct++; correct++; } else missed.push(q);
    topics.set(name, t);
  }
  return { correct, total: quiz.questions.length, topics: [...topics.values()].sort((a, b) => a.correct / a.total - b.correct / b.total), missed };
}

export function questionToCard(q: QuizQuestion): { front: string; back: string } {
  const front = q.type === 'boolean' ? `True or false: ${q.prompt}` : q.prompt;
  return { front, back: q.explanation ? `${q.answer}\n\n${q.explanation}` : q.answer };
}
