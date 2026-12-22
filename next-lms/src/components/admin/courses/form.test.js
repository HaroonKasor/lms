/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import {
    bandsWithMin,
    coursePayload,
    decodeEntities,
    emptyForm,
    errorsToast,
    fieldErrorFromApi,
    formFromCourse,
    locate,
    uncoveredRanges,
    validateBasics,
    validateDetails,
} from './form';
import { buildChecklist } from './wizard/PublishChecklist';

const filledBasics = (over = {}) => ({
    ...emptyForm(),
    type: 'CLASSROOM',
    courseCode: 'QA-1',
    categoryId: '22',
    title: 'คอร์ส',
    titleEn: 'Course',
    ...over,
});

const complete = (over = {}) => {
    const form = filledBasics();
    form.description = 'รายละเอียด';
    form.instructorIds = ['37'];
    form.publishing = { status: 'active', visibility: 'public', approval: 'auto', certificate: 'none', autoApproveCertificate: '', allowPrint: '', templateId: '' };
    return { ...form, ...over };
};

describe('step 1 validation', () => {
    test('empty form: every required field, with the Figma copy', () => {
        const errors = validateBasics(emptyForm());
        expect(errors).toEqual({
            type: 'เลือกประเภทคอร์ส',
            courseCode: 'กรอกรหัสคอร์ส',
            categoryId: 'เลือกหมวดหมู่',
            title: 'กรอกชื่อคอร์ส (ไทย)',
            titleEn: 'กรอกชื่อคอร์ส (อังกฤษ)',
        });
        expect(errorsToast(errors)).toBe('บันทึกไม่ได้ ต้องแก้ 5 ช่องในขั้นที่ 1');
    });

    test('the type binding is required: media course for MEDIA, exam category for EXAM; TinCan refused', () => {
        expect(validateBasics(filledBasics({ type: 'MEDIA' }))).toEqual({ mediaCourseId: 'เลือกคอร์สสื่อ' });
        expect(validateBasics(filledBasics({ type: 'EXAM' }))).toEqual({ examCategoryKey: 'เลือกหมวดข้อสอบ' });
        expect(Object.keys(validateBasics(filledBasics({ type: 'TINCAN' })))).toEqual(['type']);
        expect(validateBasics(filledBasics({ courseCode: 'x'.repeat(101) })).courseCode).toBe('รหัสคอร์สต้องไม่เกิน 100 ตัวอักษร');
    });
});

describe('step 2 validation', () => {
    test('publishing has no defaults: the four choices are required (L-B2.5 toast)', () => {
        const form = complete();
        form.publishing = { ...form.publishing, status: '', visibility: '', approval: '', certificate: '' };
        const errors = validateDetails(form);
        expect(errors).toEqual({ status: 'เลือกสถานะ', visibility: 'เลือกการมองเห็น', approval: 'เลือกวิธีอนุมัติ', certificate: 'เลือกว่าจะออกใบประกาศหรือไม่' });
        expect(errorsToast(errors)).toBe('บันทึกไม่ได้ ต้องเลือก 4 ช่องในการเผยแพร่');
    });

    test('issuing a certificate needs the two extra choices; EXAM never issues', () => {
        const form = complete();
        form.publishing.certificate = 'issue';
        expect(validateDetails(form)).toEqual({ autoApproveCertificate: 'เลือกวิธีอนุมัติใบประกาศ', allowPrint: 'เลือกว่าจะให้พิมพ์หรือไม่' });
        const exam = complete({ type: 'EXAM', examCategoryKey: 'คลัง / หมวด' });
        exam.publishing.certificate = '';
        expect(validateDetails(exam)).toEqual({});
        expect(coursePayload(exam).certificate).toBe('none');
    });

    test('description and an instructor are required for a full save, not for a draft', () => {
        const form = complete({ description: '', instructorIds: [] });
        expect(validateDetails(form)).toMatchObject({ description: 'กรอกรายละเอียดคอร์ส', instructorIds: 'เลือกผู้สอนอย่างน้อย 1 คน' });
        expect(validateDetails(form, { draft: true })).toEqual({});
    });

    test('test settings mirror the API: 1–1440 minutes, warning below the limit, pass 0–100, attempts ≥ 1', () => {
        const form = complete();
        form.postTest = { ...form.postTest, enabled: true, examSetId: '2', attempts: '0', timeLimitMin: '30', warningTimeMin: '30', passMark: '101', gradeBands: [] };
        expect(validateDetails(form)).toEqual({
            'postTest.attempts': 'ใส่จำนวนครั้งอย่างน้อย 1',
            'postTest.warningTimeMin': 'เวลาแจ้งเตือนต้องน้อยกว่าเวลาสอบ',
            'postTest.passMark': 'ใส่คะแนนผ่าน 0–100',
        });
        form.preTest = { ...form.preTest, enabled: true, examSetId: '', timeLimitMin: '0', warningTimeMin: '', passMark: '50' };
        expect(validateDetails(form)).toMatchObject({ 'preTest.examSetId': 'เลือกชุดข้อสอบ', 'preTest.timeLimitMin': 'ใส่เวลาสอบ 1–1440 นาที' });
    });

    test('grade bands: min follows the previous max, names unique, uncovered tail reported', () => {
        const bands = [{ name: 'ควรปรับปรุง', max: '59' }, { name: 'ผ่าน', max: '79' }, { name: 'ดี', max: '89' }];
        expect(bandsWithMin(bands).map((b) => b.min)).toEqual([0, 60, 80]);
        expect(uncoveredRanges(bands)).toEqual([[90, 100]]);
        const form = complete();
        form.postTest = { ...form.postTest, enabled: true, examSetId: '2', attempts: '3', timeLimitMin: '45', warningTimeMin: '5', passMark: '70', gradeBands: [{ name: 'ผ่าน', max: '50' }, { name: 'ผ่าน', max: '40' }] };
        expect(validateDetails(form)['postTest.gradeBands']).toBeTruthy();
    });

    test('registration: whole numbers, a positive cap when not unlimited, end not before start', () => {
        const form = complete();
        form.registration = { anytime: false, from: '2026-12-10', to: '2026-12-01', hours: '', minutes: '', lessonCount: '', unlimitedLearners: false, maxLearners: '0' };
        expect(validateDetails(form)).toEqual({ 'registration.range': 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม', 'registration.maxLearners': 'ใส่จำนวนผู้เรียนมากกว่า 0' });
    });
});

describe('payloads', () => {
    test('draft payload: saveDraft, no publishing fields, broken optional parts left unchanged', () => {
        const form = complete();
        form.postTest = { ...form.postTest, enabled: true, examSetId: '', timeLimitMin: '' };
        const payload = coursePayload(form, { draft: true });
        expect(payload.saveDraft).toBe(true);
        expect(payload).not.toHaveProperty('status');
        expect(payload).not.toHaveProperty('postTest');
        expect(payload.preTest).toBeNull();
    });

    test('full payload: numbers typed, bands with min, registration minutes', () => {
        const form = complete();
        form.postTest = { ...form.postTest, enabled: true, examSetId: '2', attempts: '3', timeLimitMin: '45', warningTimeMin: '', passMark: '70', gradeBands: [{ name: 'ผ่าน', max: '89' }] };
        form.registration = { ...form.registration, hours: '2', minutes: '30', lessonCount: '5' };
        form.publishing = { ...form.publishing, certificate: 'issue', autoApproveCertificate: 'true', allowPrint: 'false' };
        const payload = coursePayload(form);
        expect(payload.postTest).toMatchObject({ examSetId: 2, attempts: 3, timeLimitMin: 45, warningTimeMin: 0, passMark: 70, gradeBands: [{ name: 'ผ่าน', min: 0, max: 89 }] });
        expect(payload.registration).toMatchObject({ durationMinutes: 150, lessonCount: 5, maxLearners: null });
        expect(payload).toMatchObject({ status: 'active', certificate: 'issue', autoApproveCertificate: true, allowPrint: false, instructorIds: [37], categoryId: 22 });
        expect(payload).not.toHaveProperty('saveDraft');
    });

    test('formFromCourse: drafts start with no publishing choice; Markdown entities decoded', () => {
        const form = formFromCourse({ id: 5, authoringType: 'CLASSROOM', authoringStatus: 'inactive', authoringVisibility: 'hidden', authoringApproval: null, description: 'a &amp; b &gt; c', instructorIds: [1], registrationConfig: { durationMinutes: 95 } });
        expect(form.publishing.status).toBe('');
        expect(form.description).toBe('a & b > c');
        expect(form.registration).toMatchObject({ hours: '1', minutes: '35' });
        expect(decodeEntities('&lt;script&gt;')).toBe('<script>');
    });
});

describe('API errors map to fields and steps', () => {
    test('code / field → field message, step and section', () => {
        expect(fieldErrorFromApi({ code: 'COURSE_CODE_EXISTS', field: 'courseCode' })).toEqual({ key: 'courseCode', message: 'รหัสนี้ถูกใช้แล้วในองค์กร' });
        expect(fieldErrorFromApi({ code: 'PUBLISHING_REQUIRED', field: 'visibility' })).toEqual({ key: 'visibility', message: 'เลือกการมองเห็น' });
        expect(fieldErrorFromApi({ code: 'INVALID_PASS_MARK', field: 'passMark' }, { preTest: { enabled: true }, postTest: { enabled: false } })).toEqual({ key: 'preTest.passMark', message: 'ใส่คะแนนผ่าน 0–100' });
        expect(fieldErrorFromApi({ code: 'INTERNAL_ERROR' })).toBeNull();
        expect(locate('courseCode')).toEqual({ step: 1, section: null });
        expect(locate('postTest.passMark')).toEqual({ step: 2, section: 'assessment' });
        expect(locate('status')).toEqual({ step: 2, section: 'publishing' });
    });
});

describe('publish checklist', () => {
    test('passes the checked items and warns when no round is open or the course is hidden', () => {
        const form = complete();
        form.publishing.visibility = 'hidden';
        const items = buildChecklist(form, { cohorts: [] });
        expect(items.filter((i) => !i.ok).map((i) => i.key)).toEqual(['rounds', 'hidden']);
        const open = buildChecklist(complete(), { authoringStatus: 'active', authoringVisibility: 'public', cohorts: [{ authoringStatus: null, authoringVisibility: null, registration_end: null }] });
        expect(open.every((i) => i.ok)).toBe(true);
    });
});
