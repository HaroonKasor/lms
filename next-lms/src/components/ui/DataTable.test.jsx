/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DataTable from './DataTable';

const rows = [
    { id: 'c1', code: 'SAF-001', name: 'ความปลอดภัยในที่ทำงาน', learners: 120 },
    { id: 'c2', code: 'PDP-014', name: 'กฎหมาย PDPA เบื้องต้น', learners: 45 },
    { id: 'c3', code: 'EXM-021', name: 'แบบทดสอบก่อนเรียน', learners: 300 },
];

const columns = [
    { key: 'code', header: 'รหัส', width: '20%', sortable: true },
    { key: 'name', header: 'ชื่อคอร์ส', width: '50%', role: 'primary', sortable: true },
    { key: 'learners', header: 'ผู้เรียน', width: '30%', align: 'end', sortable: true },
];

const bodyRows = () => screen.getAllByRole('row').slice(1);

describe('DataTable selection', () => {
    it('selects all visible rows from the header, shows a dash for a partial selection', async () => {
        const user = userEvent.setup();
        const onSelectionChange = jest.fn();
        render(<DataTable label="คอร์ส" columns={columns} rows={rows} selectable onSelectionChange={onSelectionChange} />);
        const all = screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' });
        expect(all).not.toBeChecked();
        expect(all.indeterminate).toBe(false);

        await user.click(screen.getByRole('checkbox', { name: 'เลือก ความปลอดภัยในที่ทำงาน' }));
        expect(all.indeterminate).toBe(true);
        expect(screen.getAllByText('เลือกแล้ว 1 รายการ').length).toBeGreaterThan(0);

        await user.click(all);
        expect(all).toBeChecked();
        expect(all.indeterminate).toBe(false);
        expect(onSelectionChange).toHaveBeenLastCalledWith(['c1', 'c2', 'c3']);

        await user.click(all);
        expect(all).not.toBeChecked();
        expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    });

    it('always shows bulk actions, disables the ones that cannot apply and passes the ids', async () => {
        const user = userEvent.setup();
        const archive = jest.fn();
        render(
            <DataTable
                label="คอร์ส"
                columns={columns}
                rows={rows}
                selectable
                bulkActions={[
                    { label: 'เก็บถาวร', onClick: archive },
                    { label: 'เผยแพร่', disabled: (ids) => ids.includes('c3'), onClick: () => {} },
                ]}
            />,
        );
        await user.click(screen.getByRole('checkbox', { name: 'เลือก แบบทดสอบก่อนเรียน' }));
        expect(screen.getByRole('button', { name: 'เผยแพร่' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'เก็บถาวร' }));
        expect(archive).toHaveBeenCalledWith(['c3'], expect.objectContaining({ clear: expect.any(Function) }));
    });

    it('clears the selection when the filters change (resetKey)', async () => {
        const user = userEvent.setup();
        const { rerender } = render(<DataTable label="คอร์ส" columns={columns} rows={rows} selectable resetKey="q=" />);
        await user.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        expect(screen.getByRole('checkbox', { name: 'เลือก กฎหมาย PDPA เบื้องต้น' })).toBeChecked();

        rerender(<DataTable label="คอร์ส" columns={columns} rows={rows.slice(0, 2)} selectable resetKey="q=กฎ" />);
        expect(screen.getByRole('checkbox', { name: 'เลือก กฎหมาย PDPA เบื้องต้น' })).not.toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' })).not.toBeChecked();
        expect(screen.queryByRole('button', { name: 'ล้างการเลือก' })).not.toBeInTheDocument();
    });

    it('never keeps rows that are no longer visible in the selection', async () => {
        const user = userEvent.setup();
        const onSelectionChange = jest.fn();
        const { rerender } = render(
            <DataTable label="คอร์ส" columns={columns} rows={rows} selectable onSelectionChange={onSelectionChange} />,
        );
        await user.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        rerender(<DataTable label="คอร์ส" columns={columns} rows={rows.slice(1)} selectable onSelectionChange={onSelectionChange} />);
        expect(screen.getAllByText('เลือกแล้ว 2 รายการ').length).toBeGreaterThan(0);
    });
});

describe('DataTable sorting', () => {
    it('toggles aria-sort and the row order', async () => {
        const user = userEvent.setup();
        render(<DataTable label="คอร์ส" columns={columns} rows={rows} />);
        const header = screen.getByRole('columnheader', { name: /ผู้เรียน/ });
        expect(header).toHaveAttribute('aria-sort', 'none');

        await user.click(within(header).getByRole('button'));
        expect(header).toHaveAttribute('aria-sort', 'ascending');
        expect(within(bodyRows()[0]).getByText('PDP-014')).toBeInTheDocument();

        await user.click(within(header).getByRole('button'));
        expect(header).toHaveAttribute('aria-sort', 'descending');
        expect(within(bodyRows()[0]).getByText('EXM-021')).toBeInTheDocument();

        // Sorting another column resets the previous one to "none".
        const code = screen.getByRole('columnheader', { name: /รหัส/ });
        await user.click(within(code).getByRole('button'));
        expect(code).toHaveAttribute('aria-sort', 'ascending');
        expect(header).toHaveAttribute('aria-sort', 'none');
    });

    it('reports the new sort when controlled', async () => {
        const user = userEvent.setup();
        const onSortChange = jest.fn();
        render(<DataTable label="คอร์ส" columns={columns} rows={rows} sort={{ key: 'name', direction: 'asc' }} onSortChange={onSortChange} />);
        const name = screen.getByRole('columnheader', { name: /ชื่อคอร์ส/ });
        expect(name).toHaveAttribute('aria-sort', 'ascending');
        await user.click(within(name).getByRole('button'));
        expect(onSortChange).toHaveBeenCalledWith({ key: 'name', direction: 'desc' });
    });
});

describe('DataTable states', () => {
    it('keeps the header in every state and shows the right body', async () => {
        const user = userEvent.setup();
        const onRetry = jest.fn();
        const { rerender } = render(<DataTable label="คอร์ส" columns={columns} rows={[]} status="loading" />);
        expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('columnheader', { name: /ชื่อคอร์ส/ })).toBeInTheDocument();
        expect(screen.getByText('กำลังโหลดข้อมูล')).toBeInTheDocument();

        rerender(<DataTable label="คอร์ส" columns={columns} rows={[]} emptyTitle="ยังไม่มีคอร์ส" />);
        expect(screen.getByText('ยังไม่มีคอร์ส')).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: /ชื่อคอร์ส/ })).toBeInTheDocument();

        rerender(<DataTable label="คอร์ส" columns={columns} rows={[]} isFiltered noResultsTitle="ไม่พบผลที่ตรงกับ “ปฐมนิเทศ”" />);
        expect(screen.getByText('ไม่พบผลที่ตรงกับ “ปฐมนิเทศ”')).toBeInTheDocument();

        rerender(<DataTable label="คอร์ส" columns={columns} rows={[]} status="error" errorMessage="เชื่อมต่อเซิร์ฟเวอร์ไม่ได้" onRetry={onRetry} />);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดข้อมูลไม่สำเร็จ');
        expect(screen.getByRole('alert')).toHaveTextContent('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(onRetry).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('columnheader', { name: /ชื่อคอร์ส/ })).toBeInTheDocument();
    });

    it('opens a row with the keyboard through the name button', async () => {
        const user = userEvent.setup();
        const onRowClick = jest.fn();
        render(<DataTable label="คอร์ส" columns={columns} rows={rows} onRowClick={onRowClick} />);
        screen.getByRole('button', { name: 'กฎหมาย PDPA เบื้องต้น' }).focus();
        await user.keyboard('{Enter}');
        expect(onRowClick).toHaveBeenCalledWith(rows[1]);
        await user.click(screen.getByText('PDP-014'));
        expect(onRowClick).toHaveBeenCalledTimes(2);
    });

    it('gives each row menu a name that includes the row', () => {
        render(<DataTable label="คอร์ส" columns={columns} rows={rows} rowMenu={() => [{ label: 'แก้ไข', onSelect: () => {} }]} />);
        expect(screen.getByRole('button', { name: 'ตัวเลือกของ แบบทดสอบก่อนเรียน' })).toBeInTheDocument();
    });
});
