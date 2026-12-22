/** @jest-environment node */
import { DEFAULT_TEMPLATE_FIELDS, validateTemplateFields, validateTemplateInput } from './templates';

test('template fields require every positioned field and normalized coordinates', () => {
    expect(validateTemplateFields(DEFAULT_TEMPLATE_FIELDS)).toEqual(DEFAULT_TEMPLATE_FIELDS);
    expect(validateTemplateFields({ ...DEFAULT_TEMPLATE_FIELDS, recipient: { x: 1.1, y: 0.5 } })).toBeNull();
    expect(validateTemplateFields({ recipient: { x: 0.5, y: 0.5 } })).toBeNull();
});
test('template mutation rejects unknown keys and invalid names', () => {
    expect(validateTemplateInput({ name: '', fields: DEFAULT_TEMPLATE_FIELDS }).error).toBe('name');
    expect(validateTemplateInput({ name: 'ok', fields: DEFAULT_TEMPLATE_FIELDS, unsafe: true }).error).toBe('unsafe');
});
