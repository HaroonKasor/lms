/** @jest-environment node */
import { gradeQuizQuestions, packagePublic, validatePage, validateQuestions } from './service';

test('learner payload strips correct quiz answers deeply', () => { const value = packagePublic({ id: 1n, courseId: 2n, title: 'x', status: 'published', version: 1, pages: [{ id: 3n, orderNo: 1, type: 'quiz', questions: [{ id: 4n, orderNo: 1, type: 'single', question: 'q', options: ['a'], correctAnswers: ['a'], feedback: 'f' }] }] }); expect(JSON.stringify(value)).not.toContain('correctAnswers'); });
test('quiz validation requires a server-side correct answer', () => expect(() => validateQuestions([{ type: 'single', question: 'q', options: ['a'], correctAnswers: [] }])).toThrow('คำถาม'));
test('content markdown drops HTML, including script contents', () => expect(validatePage({ type: 'content', markdown: '<script>x</script>เนื้อหา' }).markdown).toBe('เนื้อหา'));
test('server grades single, multi, and true-false answers without trusting client correctness', () => {
  const questions = [{ id: 1, type: 'single', correctAnswers: ['a'] }, { id: 2, type: 'multi', correctAnswers: ['a', 'b'] }, { id: 3, type: 'truefalse', correctAnswers: ['true'] }];
  expect(gradeQuizQuestions(questions, { 1: ['a'], 2: ['b', 'a'], 3: ['false'] }).map((x) => x.correct)).toEqual([true, true, false]);
});

describe('QA round 3 N11: markdown sanitiser', () => {
  const clean = (markdown) => validatePage({ type: 'content', markdown: `${markdown} ok` }).markdown;
  test.each([
    '[x](javascript:alert(1))',
    '[x]( JavaScript:alert(1))',
    '[x](java	script:alert(1))',
    '[x](javascript&#58;alert(1))',
    '[x](%6Aavascript:alert(1))',
    '![i](data:text/html;base64,PHNjcmlwdD4=)',
    '[x](vbscript:msgbox(1))',
    '[r]: javascript:alert(1)',
    '<javascript:alert(1)>',
    '[x](file:///etc/passwd)',
    '[x](ftp://example.com/a)',
  ])('%s loses its dangerous scheme', (markdown) => {
    expect(clean(markdown)).not.toMatch(/javascript\s*:|vbscript:|data:|file:|ftp:/i);
  });
  test('unclosed tags and event handlers are removed by the parser', () => {
    expect(clean('ข้อความ <img src=x onerror=alert(1)')).toBe('ข้อความ');
    expect(clean('<div><a href="javascript:x">y')).not.toMatch(/<|javascript/i);
  });
  test('normal links, images and text survive', () => {
    expect(clean('[เว็บ](https://example.com) ![รูป](/api/x.png) [a](#top) [m](mailto:a@b.co)')).toContain('[เว็บ](https://example.com) ![รูป](/api/x.png) [a](#top) [m](mailto:a@b.co)');
  });
});
