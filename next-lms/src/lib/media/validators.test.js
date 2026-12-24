import { parseCourseInput } from './validators';

describe('media course cover URL', () => {
  const input = { title: 'Media course' };

  test.each([
    '/api/auth/logout',
    '/api/anything',
    'https://evil.example/pixel.gif',
    '//evil',
    '/uploads/../x',
    '/api/uploads/image?file=../x.png',
    '/api/uploads/image?file=%2e%2e.png',
    '/api/uploads/image?file=x%2fy.png',
    '/api/uploads/image?file=folder\\x.png',
    '/api/uploads/image?file=x.png&other=1',
    '/api/uploads/image?file=x.png?other=1',
    '/api/uploads/image?file=x.png#fragment',
    '/api/uploads/image?file=x..png',
    '/api/uploads/image?file=x.svg',
    '/api/uploads/image?file=x.png\n',
    '/api/uploads/image?file=' + 'a'.repeat(500) + '.png',
    42,
    [['x.png']],
    {},
  ])('rejects unsafe cover %j', (coverPath) => {
    expect(() => parseCourseInput({ ...input, coverPath })).toThrow(
      expect.objectContaining({ code: 'INVALID_COVER_IMAGE', status: 400 }),
    );
  });

  test.each(['png', 'jpg', 'jpeg', 'webp'])('accepts the upload URL for %s', (extension) => {
    const coverPath = '/api/uploads/image?file=1760000000000-0f8fad5b-d9cb-469f-a165-70867728950e.' + extension;
    expect(parseCourseInput({ ...input, coverPath }).coverPath).toBe(coverPath);
  });

  test.each([null, ''])('normalizes a cleared cover %j to null', (coverPath) => {
    expect(parseCourseInput({ ...input, coverPath }).coverPath).toBeNull();
  });

  test('does not return coverPath when it is omitted', () => {
    expect(parseCourseInput(input)).not.toHaveProperty('coverPath');
  });
});

test.each([
  ['completionMode', ['PERCENT'], 'INVALID_COMPLETION'],
  ['completionMode', false, 'INVALID_COMPLETION'],
  ['completionMode', { toString: null }, 'INVALID_COMPLETION'],
  ['completionPercent', [50], 'INVALID_COMPLETION'],
  ['completionPercent', true, 'INVALID_COMPLETION'],
  ['completionPercent', { toString: null }, 'INVALID_COMPLETION'],
  ['seekPolicy', ['FREE'], 'INVALID_SEEK_POLICY'],
  ['seekPolicy', false, 'INVALID_SEEK_POLICY'],
  ['seekPolicy', { toString: null }, 'INVALID_SEEK_POLICY'],
])('rejects %s=%j with a coded 400', (field, value, code) => {
  expect(() => parseCourseInput({ title: 'Media course', completionMode: 'PERCENT', completionPercent: 50, [field]: value }))
    .toThrow(expect.objectContaining({ code, status: 400 }));
});

test('preserves case-insensitive settings and numeric strings', () => {
  expect(parseCourseInput({ title: 'Media course', completionMode: 'percent', completionPercent: '50', seekPolicy: 'free' }))
    .toMatchObject({ completionMode: 'PERCENT', completionPercent: 50, seekPolicy: 'FREE' });
});

test('ignores an unused scalar percentage for all-items completion', () => {
  expect(parseCourseInput({ title: 'Media course', completionMode: 'ALL_ITEMS', completionPercent: '' }).completionPercent).toBeNull();
  expect(() => parseCourseInput({ title: 'Media course', completionMode: 'ALL_ITEMS', completionPercent: [] }))
    .toThrow(expect.objectContaining({ code: 'INVALID_COMPLETION', status: 400 }));
});
