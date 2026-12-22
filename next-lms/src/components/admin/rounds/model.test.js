import {
    ACTION_APPLIES,
    emptyRoundForm,
    formFromRound,
    mergeLearnerStatus,
    qrExpiry,
    rangeText,
    registrationText,
    roundFieldError,
    roundPayload,
    shortThaiDate,
    toInstant,
    validateRound,
} from './model';

const COURSE = { authoringType: 'CLASSROOM', authoringStatus: 'active', authoringVisibility: 'public', authoringApproval: 'auto', authoringCertificate: 'none' };

const filled = (over = {}) => ({ ...emptyRoundForm(COURSE), code: 'R-1', name: 'รอบ 1', detail: 'รายละเอียด', ...over });

describe('display', () => {
    test('Buddhist-era short dates and ranges', () => {
        expect(shortThaiDate(new Date(2026, 10, 1))).toBe('1 พ.ย. 69');
        expect(rangeText(new Date(2026, 10, 1), new Date(2027, 0, 31))).toBe('1 พ.ย. 69 – 31 ม.ค. 70');
        expect(rangeText(null, null)).toBeNull();
    });

    test('registration: anytime, open window, closed', () => {
        const now = new Date(2026, 10, 14);
        expect(registrationText({}, now).kind).toBe('anytime');
        expect(registrationText({ registration_end: new Date(2026, 10, 1).toISOString() }, now).kind).toBe('closed');
        expect(registrationText({ registration_start: new Date(2026, 10, 1).toISOString(), registration_end: new Date(2026, 11, 1).toISOString() }, now)).toEqual({ kind: 'window', text: '1 พ.ย. 69 – 1 ธ.ค. 69' });
    });
});

describe('form', () => {
    test('a new round starts from the course publishing choices (spec: fallback to the course)', () => {
        expect(emptyRoundForm(COURSE)).toMatchObject({ status: 'active', visibility: 'public', approval: 'auto', certificate: 'none' });
        expect(emptyRoundForm({ ...COURSE, authoringType: 'EXAM', authoringCertificate: 'issue' }).certificate).toBe('none');
    });

    test('dates: end before start is refused on both periods (L-B3.6)', () => {
        const errors = validateRound(filled({ regAnytime: false, regFrom: '2027-05-15', regTo: '2027-05-01', learnAnytime: false, learnFrom: '2027-06-01', learnTo: '2027-05-31' }));
        expect(errors).toEqual({ regRange: 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม', learnRange: 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม' });
    });

    test('same day: the learning end time must not be before the start time', () => {
        expect(validateRound(filled({ learnAnytime: false, learnFrom: '2027-06-01', learnTo: '2027-06-01', learnFromTime: '17:00', learnToTime: '09:00' })).learnRange).toBeTruthy();
        expect(validateRound(filled({ learnAnytime: false, learnFrom: '2027-06-01', learnTo: '2027-06-01', learnFromTime: '25:00' })).learnFromTime).toBeTruthy();
    });

    test('required fields, seat cap and publishing', () => {
        const errors = validateRound({ ...emptyRoundForm({}), unlimited: false, maxLearners: '0' });
        expect(Object.keys(errors).sort()).toEqual(['approval', 'certificate', 'code', 'detail', 'maxLearners', 'name', 'status', 'visibility']);
        expect(validateRound(filled({ certificate: 'issue' }))).toEqual({ autoApproveCertificate: 'เลือกวิธีอนุมัติใบประกาศ', allowPrint: 'เลือกว่าจะให้พิมพ์หรือไม่' });
    });

    test('EXAM rounds need an exam set and valid settings', () => {
        const errors = validateRound(filled(), { isExam: true });
        expect(errors).toMatchObject({ 'exam.examSetId': 'เลือกชุดข้อสอบ', 'exam.timeLimitMin': 'ใส่เวลาสอบ 1–1440 นาที', 'exam.passMark': 'ใส่คะแนนผ่าน 0–100' });
        const ok = filled({ exam: { ...emptyRoundForm(COURSE).exam, examSetId: '2', timeLimitMin: '60', warningTimeMin: '5', questionsPerRow: '10', passMark: '70' } });
        expect(validateRound(ok, { isExam: true })).toEqual({});
        expect(roundPayload(ok, { isExam: true })).toMatchObject({ certificate: 'none', exam: { examSetId: 2, timeLimitMin: 60, warningTimeMin: 5, questionsPerRow: 10, passMark: 70 } });
    });

    test('payload: anytime → null dates, a date-only end means the end of that day, empty cap → unlimited', () => {
        const payload = roundPayload(filled({ regAnytime: false, regFrom: '2027-05-01', regTo: '2027-05-31', groupIds: ['7'] }));
        expect(new Date(payload.registrationEnd).getHours()).toBe(23);
        expect(payload).toMatchObject({ learningStart: null, learningEnd: null, maxLearners: null, groupIds: [7], status: 'active' });
        expect(toInstant('2027-06-01', '09:30')).toBe(new Date(2027, 5, 1, 9, 30).toISOString());
    });

    test('round from the API → form, with course fallbacks', () => {
        const round = { code: 'R', name: 'N', detail: 'a &amp; b', registration_start: null, registration_end: null, start_at: new Date(2027, 5, 1, 9, 0).toISOString(), end_at: new Date(2027, 7, 31, 17, 0).toISOString(), max_learners: 40, authoringStatus: null, groupIds: [5] };
        expect(formFromRound(round, COURSE)).toMatchObject({ detail: 'a & b', regAnytime: true, learnAnytime: false, learnFrom: '2027-06-01', learnFromTime: '09:00', learnToTime: '17:00', unlimited: false, maxLearners: '40', status: 'active', groupIds: ['5'] });
    });

    test('API codes map to fields', () => {
        expect(roundFieldError({ code: 'ROUND_CODE_EXISTS', field: 'code' })).toEqual({ key: 'code', message: 'รหัสรอบนี้ถูกใช้แล้วในคอร์สนี้' });
        expect(roundFieldError({ code: 'INVALID_DATE_RANGE', field: 'registrationEnd' })).toEqual({ key: 'regRange', message: 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม' });
        expect(roundFieldError({ code: 'EXAM_SET_LOCKED', field: 'exam.examSetId' }).key).toBe('exam.examSetId');
        expect(roundFieldError({ code: 'PUBLISHING_REQUIRED', field: 'approval' })).toEqual({ key: 'approval', message: 'เลือกวิธีอนุมัติ' });
    });
});

describe('learners', () => {
    test('pending / rejected / cancelled come from the course legacy statuses', () => {
        const rows = [{ enrollmentId: 1, status: 'not_started' }, { enrollmentId: 2, status: 'not_started' }, { enrollmentId: 3, status: 'learning' }];
        const merged = mergeLearnerStatus(rows, new Map([['1', 'PENDING'], ['2', 'REJECTED'], ['3', 'APPROVED']]));
        expect(merged.map((x) => x.status)).toEqual(['pending', 'rejected', 'learning']);
    });

    test('actions only apply to the statuses the API accepts', () => {
        expect(ACTION_APPLIES.approve({ status: 'pending' })).toBe(true);
        expect(ACTION_APPLIES.approve({ status: 'learning' })).toBe(false);
        expect(ACTION_APPLIES.restore({ status: 'suspended' })).toBe(true);
        expect(ACTION_APPLIES.remove({ status: 'completed' })).toBe(false);
        expect(ACTION_APPLIES.suspend({ status: 'cancelled' })).toBe(false);
    });

    test('QR expiry text', () => {
        const now = new Date(2026, 10, 14, 6, 0);
        expect(qrExpiry(7 * 24 * 3600, now)).toEqual({ when: '21 พ.ย. 2569 06:00', days: 7, hours: 168 });
    });
});
