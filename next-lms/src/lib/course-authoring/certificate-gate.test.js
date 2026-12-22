/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { isHeldForQuestionnaire, issueLegacyAutoCertificate } from './certificates';

function tx({ course = null, response = null, existing = null } = {}) {
    return {
        course: { findUnique: jest.fn(async () => course) },
        questionnaireResponse: { findUnique: jest.fn(async () => response) },
        certificate: { findUnique: jest.fn(async () => existing), create: jest.fn(async ({ data }) => ({ id: 1, ...data })) },
    };
}
const gated = { questionnaireId: 9n, questionnaire: { enabled: true, requiredForCertificate: true, deletedAt: null } };
const enrollment = { id: 51n, courseId: 53n, userId: 38n, organization_users: { users: { username: 'u', profile: { firstName: 'มานี' } } } };

test('the gate reads the course binding when the caller did not load it', async () => {
    const db = tx({ course: gated });
    await expect(isHeldForQuestionnaire(db, enrollment)).resolves.toBe(true);
    expect(db.course.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 53n } }));
    expect(db.questionnaireResponse.findUnique).toHaveBeenCalledWith(expect.objectContaining({
        where: { questionnaireId_courseId_userId: { questionnaireId: 9n, courseId: 53n, userId: 38n } },
    }));
});

test.each([
    [{ questionnaireId: null, questionnaire: null }],
    [{ questionnaireId: 9n, questionnaire: { enabled: false, requiredForCertificate: true, deletedAt: null } }],
    [{ questionnaireId: 9n, questionnaire: { enabled: true, requiredForCertificate: false, deletedAt: null } }],
    [{ questionnaireId: 9n, questionnaire: { enabled: true, requiredForCertificate: true, deletedAt: new Date() } }],
])('no hold for %o', async (course) => {
    await expect(isHeldForQuestionnaire(tx({ course }), enrollment)).resolves.toBe(false);
});

test('legacy auto issuing is held until the questionnaire is answered, then issues once', async () => {
    const held = tx({ course: gated });
    await expect(issueLegacyAutoCertificate(held, enrollment)).resolves.toEqual({ pending: true, reasonCode: 'QUESTIONNAIRE_REQUIRED', issued: false });
    expect(held.certificate.create).not.toHaveBeenCalled();
    const answered = tx({ course: gated, response: { id: 1 } });
    const result = await issueLegacyAutoCertificate(answered, enrollment);
    expect(result.issued).toBe(true);
    expect(answered.certificate.create).toHaveBeenCalledTimes(1);
});

test('no route issues a course certificate around the gate', () => {
    const root = path.join(__dirname, '..', '..', 'app', 'api');
    const offenders = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name === 'route.js' && /\bissueCertificate\(/.test(fs.readFileSync(full, 'utf8'))) offenders.push(path.relative(root, full));
        }
    };
    walk(root);
    expect(offenders).toEqual([]);
});
