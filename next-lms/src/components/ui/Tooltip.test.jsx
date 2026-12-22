/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import Tooltip from './Tooltip';

test('default wrapper stays inline; block fills the row', () => {
    const { rerender } = render(
        <Tooltip content="hint">
            <a href="/x">link</a>
        </Tooltip>,
    );
    expect(screen.getByRole('link').parentElement).toHaveClass('inline-flex');
    rerender(
        <Tooltip content="hint" block>
            <a href="/x">link</a>
        </Tooltip>,
    );
    expect(screen.getByRole('link').parentElement).toHaveClass('flex', 'w-full');
    expect(screen.getByRole('link').parentElement).not.toHaveClass('inline-flex');
});
