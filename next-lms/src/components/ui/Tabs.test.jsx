/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
// lucide-react ships ESM under the "browser" export condition that jsdom uses by
// default; the CommonJS build is picked here without changing the shared Jest config.
import { render, screen, fireEvent } from '@testing-library/react';
import Tabs, { Tab, TabList, TabPanel } from './Tabs';

function renderTabs(props = {}) {
    return render(
        <Tabs defaultValue="a" label="แผงบทเรียน" {...props}>
            <TabList>
                <Tab value="a">บทเรียน</Tab>
                <Tab value="b">ข้อความ</Tab>
                <Tab value="c" disabled>
                    ปิดอยู่
                </Tab>
                <Tab value="d">ไฟล์</Tab>
            </TabList>
            <TabPanel value="a">แผง A</TabPanel>
            <TabPanel value="b">แผง B</TabPanel>
            <TabPanel value="d">แผง D</TabPanel>
        </Tabs>,
    );
}

describe('Tabs', () => {
    it('uses roving tabindex: only the selected tab is in the tab order', () => {
        renderTabs();
        const [a, b, , d] = screen.getAllByRole('tab');
        expect(a).toHaveAttribute('tabindex', '0');
        expect(b).toHaveAttribute('tabindex', '-1');
        expect(d).toHaveAttribute('tabindex', '-1');
        expect(screen.getByRole('tablist', { name: 'แผงบทเรียน' })).toBeInTheDocument();
    });

    it('moves focus and selection with the arrow keys, skipping disabled tabs and wrapping', () => {
        const onValueChange = jest.fn();
        renderTabs({ onValueChange });
        const tab = (name) => screen.getByRole('tab', { name });

        tab('บทเรียน').focus();
        fireEvent.keyDown(tab('บทเรียน'), { key: 'ArrowRight' });
        expect(tab('ข้อความ')).toHaveFocus();
        expect(tab('ข้อความ')).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('tabpanel')).toHaveTextContent('แผง B');

        fireEvent.keyDown(tab('ข้อความ'), { key: 'ArrowRight' });
        expect(tab('ไฟล์')).toHaveFocus();
        expect(tab('ปิดอยู่')).toHaveAttribute('aria-selected', 'false');

        fireEvent.keyDown(tab('ไฟล์'), { key: 'ArrowRight' });
        expect(tab('บทเรียน')).toHaveFocus();

        fireEvent.keyDown(tab('บทเรียน'), { key: 'ArrowLeft' });
        expect(tab('ไฟล์')).toHaveFocus();
        expect(onValueChange).toHaveBeenLastCalledWith('d');
    });

    it('jumps with Home and End', () => {
        renderTabs();
        const tab = (name) => screen.getByRole('tab', { name });
        tab('บทเรียน').focus();
        fireEvent.keyDown(tab('บทเรียน'), { key: 'End' });
        expect(tab('ไฟล์')).toHaveFocus();
        fireEvent.keyDown(tab('ไฟล์'), { key: 'Home' });
        expect(tab('บทเรียน')).toHaveFocus();
    });

    it('links each panel to its tab', () => {
        renderTabs();
        const panel = screen.getByRole('tabpanel', { name: 'บทเรียน' });
        expect(panel).toHaveTextContent('แผง A');
        expect(screen.getByRole('tab', { name: 'บทเรียน' })).toHaveAttribute('aria-controls', panel.id);
    });
});
