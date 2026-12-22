/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
// lucide-react ships ESM under the "browser" export condition that jsdom uses by
// default; the CommonJS build is picked here without changing the shared Jest config.
import { render, screen, fireEvent } from '@testing-library/react';
import Field from './Field';
import Input from './Input';
import Textarea from './Textarea';
import Select from './Select';

const options = [
    { value: 'safety', label: 'ความปลอดภัย' },
    { value: 'service', label: 'งานบริการ' },
    { value: 'archived', label: 'เก็บถาวร', disabled: true },
    { value: 'office', label: 'งานสำนักงาน' },
];

describe('Field', () => {
    it('labels the control', () => {
        render(
            <Field label="ชื่อคอร์ส" required>
                <Input />
            </Field>,
        );
        const input = screen.getByRole('textbox', { name: /ชื่อคอร์ส/ });
        expect(input).toBeRequired();
        expect(input).not.toHaveAttribute('aria-invalid');
        expect(input).not.toHaveAttribute('aria-describedby');
    });

    it('links the inline error with aria-describedby and marks the control invalid', () => {
        render(
            <Field label="ชื่อคอร์ส" required error="กรอกชื่อคอร์ส">
                <Input />
            </Field>,
        );
        const input = screen.getByRole('textbox', { name: /ชื่อคอร์ส/ });
        const describedBy = input.getAttribute('aria-describedby');
        expect(describedBy).toBeTruthy();
        expect(document.getElementById(describedBy)).toHaveTextContent('กรอกชื่อคอร์ส');
        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(input).toHaveAccessibleDescription('กรอกชื่อคอร์ส');
    });

    it('keeps an existing aria-describedby next to the error id', () => {
        render(
            <>
                <p id="extra">ข้อมูลเพิ่ม</p>
                <Field label="รายละเอียด" error="ยาวเกินไป">
                    <Textarea aria-describedby="extra" />
                </Field>
            </>,
        );
        const textarea = screen.getByRole('textbox', { name: 'รายละเอียด' });
        expect(textarea.getAttribute('aria-describedby').split(' ')).toHaveLength(2);
        expect(textarea).toHaveAccessibleDescription('ข้อมูลเพิ่ม ยาวเกินไป');
    });

    it('passes disabled down to the control', () => {
        render(
            <Field label="ชื่อคอร์ส" disabled>
                <Input />
            </Field>,
        );
        expect(screen.getByRole('textbox')).toBeDisabled();
    });
});

describe('Select', () => {
    it('is labelled by the Field and linked to its error', () => {
        render(
            <Field label="หมวดหมู่" required error="เลือกหมวดหมู่">
                <Select options={options} />
            </Field>,
        );
        const trigger = screen.getByRole('combobox', { name: /หมวดหมู่/ });
        expect(trigger).toHaveAttribute('aria-invalid', 'true');
        expect(trigger).toHaveAttribute('aria-required', 'true');
        expect(trigger).toHaveAccessibleDescription('เลือกหมวดหมู่');
    });

    it('opens, moves past disabled options and picks with the keyboard', () => {
        const onChange = jest.fn();
        render(<Select aria-label="หมวดหมู่" options={options} defaultValue="service" onChange={onChange} name="category" />);
        const trigger = screen.getByRole('combobox', { name: 'หมวดหมู่' });
        expect(trigger).toHaveAttribute('aria-expanded', 'false');

        fireEvent.keyDown(trigger, { key: 'ArrowDown' });
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(trigger.getAttribute('aria-activedescendant')).toMatch(/-1$/);

        fireEvent.keyDown(trigger, { key: 'ArrowDown' });
        // index 2 is disabled, so the active option jumps to index 3
        expect(trigger.getAttribute('aria-activedescendant')).toMatch(/-3$/);

        fireEvent.keyDown(trigger, { key: 'Enter' });
        expect(onChange).toHaveBeenCalledWith('office', options[3]);
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(trigger).toHaveTextContent('งานสำนักงาน');
        expect(document.querySelector('input[type="hidden"][name="category"]')).toHaveValue('office');
    });

    it('closes on Escape without changing the value', () => {
        const onChange = jest.fn();
        render(<Select aria-label="หมวดหมู่" options={options} defaultValue="safety" onChange={onChange} />);
        const trigger = screen.getByRole('combobox');
        fireEvent.keyDown(trigger, { key: 'Enter' });
        fireEvent.keyDown(trigger, { key: 'ArrowDown' });
        fireEvent.keyDown(trigger, { key: 'Escape' });
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(onChange).not.toHaveBeenCalled();
        expect(trigger).toHaveTextContent('ความปลอดภัย');
    });

    it('does not pick a disabled option by click', () => {
        const onChange = jest.fn();
        render(<Select aria-label="หมวดหมู่" options={options} onChange={onChange} />);
        fireEvent.click(screen.getByRole('combobox'));
        fireEvent.click(screen.getByRole('option', { name: 'เก็บถาวร' }));
        expect(onChange).not.toHaveBeenCalled();
    });
});
