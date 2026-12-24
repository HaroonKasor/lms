/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Stars, StarsInput } from './Stars';
import Dropzone, { matchesAccept } from './Dropzone';
import DateRangePicker from './DateRangePicker';
import { Markdown, safeHref } from './RichText';
import Stepper from './Stepper';
import { ProgressBar } from './Progress';
import { initialsOf } from './Avatar';

describe('Stars', () => {
    it('reads the rating as "x จาก 5", half stars included', () => {
        render(<Stars value={4.5} />);
        expect(screen.getByRole('img', { name: '4.5 จาก 5' })).toBeInTheDocument();
    });

    it('input behaves as a radio group from the keyboard', async () => {
        const user = userEvent.setup();
        const onChange = jest.fn();
        render(<StarsInput label="ให้คะแนนคอร์ส" onChange={onChange} />);
        const group = screen.getByRole('radiogroup', { name: 'ให้คะแนนคอร์ส' });
        const radios = within(group).getAllByRole('radio');
        expect(radios).toHaveLength(5);
        // One tab stop: the first star until something is chosen.
        expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1]);

        await user.tab();
        expect(radios[0]).toHaveFocus();
        await user.keyboard('{ArrowRight}{ArrowRight}');
        expect(radios[2]).toHaveFocus();
        expect(radios[2]).toHaveAttribute('aria-checked', 'true');
        expect(onChange).toHaveBeenLastCalledWith(3);

        await user.keyboard('{End}');
        expect(screen.getByRole('radio', { name: '5 ดาว' })).toHaveAttribute('aria-checked', 'true');
        await user.keyboard('{ArrowRight}');
        expect(screen.getByRole('radio', { name: '1 ดาว' })).toHaveFocus(); // wraps
        await user.keyboard('{ArrowLeft}');
        expect(onChange).toHaveBeenLastCalledWith(5);
        expect(radios.map((r) => r.tabIndex)).toEqual([-1, -1, -1, -1, 0]);
    });
});

describe('Dropzone', () => {
    const file = (name, type, size) => {
        const f = new File(['x'], name, { type });
        Object.defineProperty(f, 'size', { value: size });
        return f;
    };

    it('matches accept rules by extension, wildcard and exact type', () => {
        expect(matchesAccept(file('a.ZIP', '', 1), '.zip')).toBe(true);
        expect(matchesAccept(file('a.png', 'image/png', 1), 'image/*')).toBe(true);
        expect(matchesAccept(file('a.pdf', 'application/pdf', 1), '.zip,image/*')).toBe(false);
    });

    it('rejects a wrong type with an inline error linked to the input', async () => {
        const user = userEvent.setup({ applyAccept: false });
        const onFileChange = jest.fn();
        render(<Dropzone label="ไฟล์คอร์ส" accept=".zip" acceptLabel="ZIP" maxSize={1024} onFileChange={onFileChange} />);
        const input = screen.getByLabelText('ไฟล์คอร์ส', { selector: 'input' });
        await user.upload(input, file('notes.pdf', 'application/pdf', 100));
        expect(onFileChange).not.toHaveBeenCalled();
        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(input).toHaveAccessibleDescription(/ไฟล์ประเภทนี้ใช้ไม่ได้ เลือกไฟล์ ZIP/);
        expect(screen.getByText('notes.pdf')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'เลือกไฟล์ใหม่' })).toBeInTheDocument();
    });

    it('rejects a file over maxSize and accepts a valid one after', async () => {
        const user = userEvent.setup({ applyAccept: false });
        const onFileChange = jest.fn();
        render(<Dropzone label="ไฟล์คอร์ส" accept=".zip" maxSize={1024} onFileChange={onFileChange} />);
        const input = screen.getByLabelText('ไฟล์คอร์ส', { selector: 'input' });
        await user.upload(input, file('big.zip', 'application/zip', 5000));
        expect(screen.getByText(/ไฟล์ใหญ่เกิน 1.0 KB/)).toBeInTheDocument();
        expect(onFileChange).not.toHaveBeenCalled();

        await user.upload(input, file('ok.zip', 'application/zip', 500));
        expect(onFileChange).toHaveBeenCalledWith(expect.objectContaining({ name: 'ok.zip' }));
        expect(input).not.toHaveAttribute('aria-invalid');
        expect(screen.queryByText(/ไฟล์ใหญ่เกิน/)).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'นำ ok.zip ออก' }));
        expect(onFileChange).toHaveBeenLastCalledWith(null);
    });

    it('accepts a dropped file', () => {
        const onFileChange = jest.fn();
        render(<Dropzone label="รูปปก" accept="image/*" onFileChange={onFileChange} />);
        const zone = screen.getByText('เลือกไฟล์').closest('label');
        fireEvent.drop(zone, { dataTransfer: { files: [file('cover.png', 'image/png', 10)] } });
        expect(onFileChange).toHaveBeenCalledWith(expect.objectContaining({ name: 'cover.png' }));
    });
});

describe('DateRangePicker', () => {
    it('shows Buddhist-era years, works from the keyboard and emits ISO dates', async () => {
        const user = userEvent.setup();
        const onChange = jest.fn();
        render(<DateRangePicker aria-label="ช่วงวันที่รายงาน" today="2026-11-13" onChange={onChange} />);
        const trigger = screen.getByRole('button', { name: 'ช่วงวันที่รายงาน' });
        trigger.focus();
        await user.keyboard('{Enter}');

        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByRole('heading', { name: 'พฤศจิกายน 2569' })).toBeInTheDocument();
        const today = within(dialog).getByRole('button', { name: '13 พฤศจิกายน 2569' });
        expect(today).toHaveFocus();
        expect(today).toHaveAttribute('aria-current', 'date');

        await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowUp}'); // 13 → 11 → 4 Nov
        expect(within(dialog).getByRole('button', { name: '4 พฤศจิกายน 2569' })).toHaveFocus();
        await user.keyboard('{Enter}'); // start
        await user.keyboard('{ArrowDown}{ArrowRight}'); // 12 Nov
        await user.keyboard(' '); // end
        expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-04', to: '2026-11-12' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(trigger).toHaveTextContent('4 พ.ย. 2569 – 12 พ.ย. 2569');
        expect(trigger).toHaveFocus();
    });

    it('moves by month with PageUp and swaps a backwards pick', async () => {
        const user = userEvent.setup();
        const onChange = jest.fn();
        render(<DateRangePicker aria-label="ช่วงวันที่" today="2026-01-15" onChange={onChange} />);
        await user.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
        await user.keyboard('{Enter}'); // start 15 Jan 2026
        await user.keyboard('{PageUp}'); // 15 Dec 2025
        expect(screen.getByRole('heading', { name: 'ธันวาคม 2568' })).toBeInTheDocument();
        await user.keyboard('{Enter}');
        expect(onChange).toHaveBeenLastCalledWith({ from: '2025-12-15', to: '2026-01-15' });
    });

    it('applies a preset and closes on Escape', async () => {
        const user = userEvent.setup();
        const onChange = jest.fn();
        render(<DateRangePicker aria-label="ช่วงวันที่" today="2026-11-13" onChange={onChange} />);
        const trigger = screen.getByRole('button', { name: 'ช่วงวันที่' });
        await user.click(trigger);
        await user.click(screen.getByRole('button', { name: '7 วันล่าสุด' }));
        expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-07', to: '2026-11-13' });
        await user.click(trigger);
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
    });
});

describe('Markdown renderer', () => {
    it('shows HTML and script as text, never as elements', () => {
        const { container } = render(
            <Markdown source={'<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\n**ตัวหนา** <b>ไม่ใช่แท็ก</b>'} />,
        );
        expect(container.querySelector('script')).toBeNull();
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('b')).toBeNull();
        expect(container).toHaveTextContent('<script>alert(1)</script>');
        expect(container).toHaveTextContent('<img src=x onerror="alert(2)">');
        expect(screen.getByText('ตัวหนา').tagName).toBe('STRONG');
    });

    it('keeps safe links and drops javascript: and data: URLs', () => {
        const { container } = render(
            <Markdown source={'[คู่มือ](https://example.com/a) [ภายใน](/help/register) [ร้าย](javascript:alert(1)) [ข้อมูล](data:text/html;base64,xx)'} />,
        );
        const links = container.querySelectorAll('a');
        expect(Array.from(links).map((a) => a.getAttribute('href'))).toEqual(['https://example.com/a', '/help/register']);
        expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer nofollow');
        expect(container).toHaveTextContent('[ร้าย](javascript:alert(1))');
        expect(safeHref('//evil.example')).toBeNull();
        expect(safeHref(' JAVASCRIPT:alert(1)')).toBeNull();
    });

    it.each([
        '/\\evil.example', '\\evil.example', '/\t/evil.example', '/\n/evil.example',
        '/a/..//evil.example', '/%5Cevil.example', '/%2Fevil.example', 'java\tscript:alert(1)',
        'data:text/html,evil', 'https:evil.example', 'https://', 'vbscript:bad',
    ])('rejects unsafe href %p', (href) => {
        expect(safeHref(href)).toBeNull();
    });

    it.each(['/help/register?show=1#step', 'https://example.com/a', 'mailto:help@example.com', 'tel:+6612345678', '#section'])('keeps safe href %p', (href) => {
        expect(safeHref(href)).toBe(href);
    });

    it('renders headings, lists and quotes', () => {
        render(<Markdown source={'# หัวข้อ\n\n- หนึ่ง\n- สอง\n\n1. แรก\n2. ที่สอง\n\n> คำแนะนำ'} />);
        expect(screen.getByRole('heading', { level: 2, name: 'หัวข้อ' })).toBeInTheDocument();
        expect(screen.getAllByRole('list')).toHaveLength(2);
        expect(screen.getAllByRole('listitem')).toHaveLength(4);
        expect(screen.getByText('คำแนะนำ').closest('blockquote')).not.toBeNull();
    });
});

describe('Stepper', () => {
    const steps = [
        { id: 'basic', label: 'ข้อมูลพื้นฐาน', status: 'done' },
        { id: 'detail', label: 'รายละเอียดคอร์ส', status: 'current' },
        { id: 'publish', label: 'เผยแพร่', status: 'upcoming' },
    ];

    it('marks the current step with aria-current="step"', () => {
        render(<Stepper steps={steps} />);
        const items = screen.getAllByRole('listitem');
        expect(items[1]).toHaveAttribute('aria-current', 'step');
        expect(items[0]).not.toHaveAttribute('aria-current');
        expect(items[0]).toHaveTextContent('(เสร็จแล้ว)');
    });

    it('lets done steps be clicked, but not upcoming or current ones', async () => {
        const user = userEvent.setup();
        const onStepClick = jest.fn();
        render(<Stepper steps={steps} onStepClick={onStepClick} />);
        const buttons = screen.getAllByRole('button');
        expect(buttons).toHaveLength(1);
        await user.click(buttons[0]);
        expect(onStepClick).toHaveBeenCalledWith('basic');
    });

    it('announces an error step', () => {
        render(<Stepper steps={[{ id: 'a', label: 'ข้อมูลพื้นฐาน', status: 'error' }, { id: 'b', label: 'รายละเอียด', status: 'upcoming' }]} />);
        expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('(มีข้อผิดพลาด)');
    });
});

describe('ProgressBar and initials', () => {
    it('exposes aria-valuenow', () => {
        render(<ProgressBar value={42} label="ความคืบหน้าของคอร์ส" />);
        const bar = screen.getByRole('progressbar', { name: 'ความคืบหน้าของคอร์ส' });
        expect(bar).toHaveAttribute('aria-valuenow', '42');
        expect(bar).toHaveAttribute('aria-valuetext', '42%');
    });

    it('builds initials and skips Thai leading vowels', () => {
        expect(initialsOf('ประภาส เกียรติกุล')).toBe('ปก');
        expect(initialsOf('ศิริวรรณ ดวงดี')).toBe('ศด');
        expect(initialsOf('somchai jaidee')).toBe('SJ');
        expect(initialsOf('')).toBe('');
    });
});
