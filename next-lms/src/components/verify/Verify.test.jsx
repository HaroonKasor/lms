/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { formatStudyTime, normaliseCode, toView } from './verifyResult';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }) }));

import { VerifyResult } from './VerifyView';
import VerifyForm from './VerifyForm';

const CODE = 'cert_w6kstXIPz6bHbDF9RIU9y6FfgJOKy9wbd4jOH_Un5Ao';
const valid = { ok: true, status: 200, data: { holderName: 'นภัสสร มีสุข', title: 'Excel พื้นฐาน', issuedAt: '2026-10-27T07:00:00.000Z', hours: 125 / 60, status: 'valid', type: 'course' } };

describe('verify view mapping', () => {
    it('valid (B5.6): every row, issuer and the code', () => {
        const view = toView(valid, CODE);
        expect(view.kind).toBe('valid');
        expect(view.rows.map((r) => [r.label, r.value])).toEqual([
            ['ชื่อผู้เรียน', 'นภัสสร มีสุข'],
            ['คอร์ส', 'Excel พื้นฐาน'],
            ['วันที่เรียนจบ', '27 ต.ค. 2569'],
            ['เวลาเรียน', '2 ชม. 05 นาที'],
            ['เลขที่', CODE],
            ['ออกโดย', 'GoSkillUp'],
        ]);
        expect(toView({ ...valid, data: { ...valid.data, type: 'path', hours: null } }, CODE).rows.map((r) => r.label)).toEqual(['ชื่อผู้เรียน', 'เส้นทาง', 'วันที่เรียนจบ', 'เลขที่', 'ออกโดย']);
    });

    it('revoked shows no holder name; 404 / 429 / 500 map to their states', () => {
        const revoked = toView({ ...valid, data: { ...valid.data, status: 'revoked' } }, CODE);
        expect(revoked).toEqual({ kind: 'revoked', code: CODE });
        expect(JSON.stringify(revoked)).not.toContain('นภัสสร');
        expect(toView({ ok: false, status: 404, data: null }, 'x')).toEqual({ kind: 'notFound' });
        expect(toView({ ok: false, status: 429, data: null, retryAfter: 125 }, 'x')).toEqual({ kind: 'rateLimited', wait: '3 นาที' });
        expect(toView({ ok: false, status: 429, data: null, retryAfter: null }, 'x')).toEqual({ kind: 'rateLimited', wait: 'สักครู่' });
        expect(toView({ ok: false, status: 500, data: null }, 'x')).toEqual({ kind: 'error' });
    });

    it('formats study time and trims codes', () => {
        expect(formatStudyTime(2)).toBe('2 ชม.');
        expect(formatStudyTime(40 / 60)).toBe('40 นาที');
        expect(formatStudyTime(null)).toBe('');
        expect(normaliseCode(`  ${'a'.repeat(200)} `)).toHaveLength(128);
    });
});

describe('VerifyResult', () => {
    it('renders each state', () => {
        const { rerender } = render(<VerifyResult view={toView(valid, CODE)} />);
        expect(screen.getByRole('heading', { name: 'ใบประกาศนี้ถูกต้อง' })).toBeInTheDocument();
        expect(screen.getByText(CODE)).toBeInTheDocument();

        rerender(<VerifyResult view={{ kind: 'revoked', code: CODE }} />);
        expect(screen.getByRole('heading', { name: 'ใบประกาศนี้ถูกยกเลิก' })).toBeInTheDocument();
        expect(screen.queryByText('นภัสสร มีสุข')).not.toBeInTheDocument();

        rerender(<VerifyResult view={{ kind: 'notFound' }} />);
        expect(screen.getByRole('heading', { name: 'ไม่พบใบประกาศเลขนี้' })).toBeInTheDocument();
        expect(screen.getByText('ตรวจตัวอักษรและตัวเลขอีกครั้ง หรือสแกน QR บนใบประกาศ')).toBeInTheDocument();

        rerender(<VerifyResult view={{ kind: 'rateLimited', wait: '3 นาที' }} />);
        expect(screen.getByRole('heading', { name: 'ตรวจสอบบ่อยเกินไป' })).toBeInTheDocument();
        expect(screen.getByText('ลองใหม่ในอีก 3 นาที')).toBeInTheDocument();
    });

    it('the form opens the canonical /verify/<code> (encoded) and refuses an empty box', async () => {
        const user = userEvent.setup();
        render(
            <ToastProvider>
                <VerifyForm />
            </ToastProvider>,
        );
        await user.click(screen.getByRole('button', { name: 'ตรวจสอบ' }));
        expect(push).not.toHaveBeenCalled();
        expect(await screen.findByText('กรอกเลขที่ใบประกาศก่อนตรวจสอบ')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'เลขที่ใบประกาศ' }), ' a/../b?c ');
        await user.click(screen.getByRole('button', { name: 'ตรวจสอบ' }));
        expect(push).toHaveBeenCalledWith('/verify/a%2F..%2Fb%3Fc');
    });
});
