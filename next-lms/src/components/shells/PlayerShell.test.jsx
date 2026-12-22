/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import PlayerShell from './PlayerShell';

jest.mock('next/link', () => ({ __esModule: true, default: ({ children, ...props }) => <a {...props}>{children}</a> }));

test('the header count says คลิป by default', () => {
    render(<PlayerShell backHref="/x" title="t" progress={{ done: 3, total: 8 }}>x</PlayerShell>);
    expect(screen.getByText('3/8 คลิป')).toBeInTheDocument();
});

test('progressUnit="page" says หน้า and keeps the bar', () => {
    render(<PlayerShell backHref="/x" title="t" progress={{ done: 3, total: 8 }} progressUnit="page">x</PlayerShell>);
    expect(screen.getByText('3/8 หน้า')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '38');
});
