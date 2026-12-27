import { describe, expect, it } from 'vitest';
import { findDuplicates, gradeAnswer, isDuplicate, parseCsv, quoteSupported, scoreAttempt, toCsv, type QuizQuestion } from '../src/index.js';

describe('csv', () => {
  it('reads quotes, line breaks and other delimiters', () => {
    expect(parseCsv('front,back\r\n"a, b","say ""hi""\nthere"\n')).toEqual([['front', 'back'], ['a, b', 'say "hi"\nthere']]);
    expect(parseCsv('q;a\n1;2')).toEqual([['q', 'a'], ['1', '2']]);
    expect(parseCsv('q\ta\n1\t2')).toEqual([['q', 'a'], ['1', '2']]);
  });
  it('survives a round trip and disarms formulas', () => {
    const rows = [['a,b', 'c"d'], ['x\ny', 'plain']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
    expect(toCsv([['=1+1']])).toBe("'=1+1");
  });
});

describe('text matching', () => {
  it('spots duplicates', () => {
    expect(isDuplicate('What is the powerhouse of the cell?', 'What is the powerhouse of the cell')).toBe(true);
    expect(isDuplicate('What does the mitochondrion make?', 'What does the ribosome make?')).toBe(false);
    expect(findDuplicates([{ id: '1', front: 'Define osmosis' }, { id: '2', front: 'define  Osmosis?' }, { id: '3', front: 'Define diffusion' }])).toHaveLength(1);
  });
  it('checks quotes against the source', () => {
    const src = 'Osmosis is the movement of water\nacross a partially permeable membrane.';
    expect(quoteSupported('movement of water across a partially permeable membrane', src)).toBe(true);
    expect(quoteSupported('photosynthesis converts light into chemical energy', src)).toBe(false);
    expect(quoteSupported('', src)).toBe(false);
  });
});

describe('quiz grading', () => {
  const q = (p: Partial<QuizQuestion>): QuizQuestion => ({ id: 'q', type: 'typed', prompt: '', options: [], answer: 'mitochondria', accepted: ['the mitochondrion'], explanation: '', topic: 'Cells', source: null, cardId: null, ...p });
  it('forgives case, accents and one slip, but not numbers', () => {
    expect(gradeAnswer(q({}), ' Mitochondria ')).toBe(true);
    expect(gradeAnswer(q({}), 'mitochondira')).toBe(true);
    expect(gradeAnswer(q({}), 'ribosome')).toBe(false);
    expect(gradeAnswer(q({}), '')).toBe(false);
    expect(gradeAnswer(q({ answer: '1914-1918' }), '1914-1919')).toBe(false);
    expect(gradeAnswer(q({ type: 'choice', answer: 'A' }), 'a')).toBe(false);
  });
  it('scores by topic, weakest first', () => {
    const questions = [q({ id: '1' }), q({ id: '2', topic: 'Genetics' })];
    const s = scoreAttempt({ questions }, { answers: { 1: { value: 'x', correct: true, overridden: false } } });
    expect(s).toMatchObject({ correct: 1, total: 2, topics: [{ topic: 'Genetics', correct: 0 }, { topic: 'Cells', correct: 1 }] });
    expect(s.missed.map((m) => m.id)).toEqual(['2']);
  });
});
