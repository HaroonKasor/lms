'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, X } from 'lucide-react';
import Button from './Button';
import Checkbox from './Checkbox';
import Menu from './Menu';
import Skeleton from './Skeleton';
import { EmptyState, ErrorState, NoResultsState } from './ListState';
import { cx, colorTransition, focusRing } from './cx';
import { t } from './strings';

/**
 * List table for admin pages. Figma: v2 course list (533:61877) — card
 * radius 20, header 44 on bg/subtle, rows 64 with border/subtle dividers,
 * 48px checkbox and menu columns; list states from 395:37755.
 *
 * Rules it enforces (ui-design-rules §3, §4, §8):
 * - The header stays in every state; loading = skeleton rows, empty,
 *   filtered-empty and error (red box + retry) are distinct.
 * - Column widths are percentages (`width: '30%'`), table-layout fixed.
 * - "Select all" sits in the header, selects only the visible rows, shows a
 *   dash for a partial selection; every bulk action is always shown and
 *   disabled (never hidden) when it cannot apply. Changing `resetKey`
 *   (filters, search, page) clears the selection.
 * - Under 640px rows become cards: name on the left, status pill top-right,
 *   other columns as "label: value". No horizontal page scroll.
 *
 * columns: [{ key, header, cell?(row), width?, sortable?, sortValue?(row),
 *             align?: 'end', role?: 'primary' | 'status' }]
 * bulkActions: [{ key?, label, icon?, tone?: 'danger',
 *                 disabled?: bool | (ids) => bool, onClick(ids, { clear }) }]
 * rowMenu: (row) => Menu items
 * toolbar: the filter bar, drawn inside the card above the table (admin
 *   design language §5: search, `label:` selects, then "ล้างตัวกรอง"); the
 *   total belongs in the footer with the pager, not here.
 *
 * Admin design language (docs/product-parity/admin-design-language.md §6):
 * 13px semibold tinted header that stays put while the page scrolls, 14px
 * rows about 56px tall with a faint hover and no zebra, and a bulk bar
 * attached to the top of the table with a count chip that clears.
 */

const EMPTY = new Set();

// Card grid on phones: [select] [name 1fr] [status] [menu]. Literal classes
// so Tailwind can see them.
const CARD_COLS = {
    smt: 'max-sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]',
    sm: 'max-sm:grid-cols-[auto_minmax(0,1fr)_auto]',
    st: 'max-sm:grid-cols-[auto_minmax(0,1fr)_auto]',
    s: 'max-sm:grid-cols-[auto_minmax(0,1fr)]',
    mt: 'max-sm:grid-cols-[minmax(0,1fr)_auto_auto]',
    m: 'max-sm:grid-cols-[minmax(0,1fr)_auto]',
    t: 'max-sm:grid-cols-[minmax(0,1fr)_auto]',
    '': 'max-sm:grid-cols-1',
};

function compare(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a).localeCompare(String(b), 'th', { numeric: true });
}

export default function DataTable({
    columns,
    rows = [],
    getRowId = (row) => row.id,
    label,
    status = 'ready',
    errorTitle,
    errorMessage,
    onRetry,
    isFiltered = false,
    emptyTitle,
    emptyAction,
    noResultsTitle,
    noResultsAction,
    sort: sortProp,
    onSortChange,
    selectable = false,
    bulkActions = [],
    resetKey,
    onSelectionChange,
    rowMenu,
    onRowClick,
    rowLabel,
    stickyTop = 0,
    skeletonRows = 5,
    footer,
    toolbar,
    className,
}) {
    const primary = columns.find((c) => c.role === 'primary') || columns[0];
    const nameOf = rowLabel || ((row) => String(row[primary.key] ?? getRowId(row)));

    // Sorting: controlled when `sort` is passed, otherwise sorted here.
    const [innerSort, setInnerSort] = useState(null);
    const sort = sortProp !== undefined ? sortProp : innerSort;
    const toggleSort = (column) => {
        const direction = sort?.key === column.key && sort.direction === 'asc' ? 'desc' : 'asc';
        const next = { key: column.key, direction };
        if (sortProp === undefined) setInnerSort(next);
        onSortChange?.(next);
    };

    let shown = rows;
    if (sortProp === undefined && sort) {
        const column = columns.find((c) => c.key === sort.key);
        const value = column?.sortValue || ((row) => row[sort.key]);
        shown = [...rows].sort((a, b) => compare(value(a), value(b)) * (sort.direction === 'desc' ? -1 : 1));
    }

    // Selection belongs to one resetKey; a new key starts empty, with no effect needed.
    const [selection, setSelection] = useState({ key: resetKey, ids: EMPTY });
    const stored = selection.key === resetKey ? selection.ids : EMPTY;
    const ready = status === 'ready';
    const visibleIds = ready ? shown.map(getRowId) : [];
    const selectedIds = visibleIds.filter((id) => stored.has(id));
    const allSelected = visibleIds.length > 0 && selectedIds.length === visibleIds.length;
    const someSelected = selectedIds.length > 0 && !allSelected;

    const commit = (ids) => {
        setSelection({ key: resetKey, ids: new Set(ids) });
        onSelectionChange?.(ids);
    };
    const clear = () => commit([]);
    const toggleRow = (id) => commit(stored.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
    const toggleAll = () => commit(allSelected ? [] : visibleIds);

    const hasMenu = typeof rowMenu === 'function';
    const statusCol = columns.find((c) => c.role === 'status');
    const cardCols = CARD_COLS[`${selectable ? 's' : ''}${hasMenu ? 'm' : ''}${statusCol ? 't' : ''}`] || CARD_COLS[''];
    const colCount = columns.length + (selectable ? 1 : 0) + (hasMenu ? 1 : 0);

    let stateContent = null;
    if (status === 'error') {
        stateContent = <ErrorState title={errorTitle} message={errorMessage} onRetry={onRetry} />;
    } else if (ready && rows.length === 0) {
        stateContent = isFiltered ? (
            <NoResultsState title={noResultsTitle} action={noResultsAction} />
        ) : (
            <EmptyState title={emptyTitle} action={emptyAction} />
        );
    }

    const thBase = 'h-10 bg-subtle px-2 text-left align-middle text-body-sm font-semibold text-ink-3 shadow-[inset_0_-1px_0_var(--color-line-subtle)] sm:sticky sm:z-10';
    const rowCard = cx(
        'max-sm:grid max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-2 max-sm:rounded-panel max-sm:border max-sm:border-line max-sm:bg-surface max-sm:p-4',
        cardCols,
    );
    const tdBase = 'h-14 px-2 py-3 align-middle max-sm:block max-sm:h-auto max-sm:p-0';

    return (
        <div className={cx('min-w-0 overflow-clip rounded-card border border-line bg-surface shadow-elev-xs', className)}>
            {/* Count announced to screen readers; the visible bar is below. */}
            <p className="sr-only" aria-live="polite">
                {selectedIds.length > 0 ? t.selectedCount(selectedIds.length) : ''}
            </p>

            {toolbar ? <div className="flex flex-col gap-3 border-b border-line-subtle p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">{toolbar}</div> : null}

            {selectable && selectedIds.length > 0 ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-brand-tint bg-brand-soft px-5 py-2.5">
                    <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-pill bg-brand pl-3 pr-1 text-body-sm font-semibold text-on-brand tabular-nums">
                        {t.selectedCount(selectedIds.length)}
                        <button
                            type="button"
                            aria-label={t.clearSelection}
                            onClick={clear}
                            className={cx('inline-flex size-5 cursor-pointer items-center justify-center rounded-pill ui-hover:bg-white/20', focusRing)}
                        >
                            <X aria-hidden="true" size={14} />
                        </button>
                    </span>
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                        {bulkActions.map((action) => {
                            const disabled = typeof action.disabled === 'function' ? action.disabled(selectedIds) : Boolean(action.disabled);
                            return (
                                <Button
                                    key={action.key || action.label}
                                    size="sm"
                                    variant={action.tone === 'danger' ? 'danger' : 'secondary'}
                                    leadingIcon={action.icon}
                                    disabled={disabled}
                                    onClick={() => action.onClick?.(selectedIds, { clear })}
                                >
                                    {action.label}
                                </Button>
                            );
                        })}
                    </div>
                </div>
            ) : null}

            <table aria-label={label} aria-busy={status === 'loading' || undefined} className="w-full table-fixed border-collapse max-sm:block">
                <colgroup className="max-sm:hidden">
                    {selectable ? <col style={{ width: 48 }} /> : null}
                    {columns.map((c) => (
                        <col key={c.key} style={c.width ? { width: c.width } : undefined} />
                    ))}
                    {hasMenu ? <col style={{ width: 48 }} /> : null}
                </colgroup>
                <thead className={cx('max-sm:block', !selectable && 'max-sm:hidden')}>
                    <tr className="border-b border-line-subtle max-sm:flex max-sm:items-center max-sm:bg-subtle max-sm:px-4 max-sm:py-1">
                        {selectable ? (
                            <th scope="col" className={cx(thBase, 'w-12 pl-5 max-sm:static max-sm:h-auto max-sm:w-auto max-sm:p-0')} style={{ top: stickyTop }}>
                                <Checkbox
                                    aria-label={t.selectAll}
                                    label={<span className="text-body text-ink sm:sr-only">{t.selectAllShort}</span>}
                                    checked={allSelected}
                                    indeterminate={someSelected}
                                    disabled={visibleIds.length === 0}
                                    onChange={toggleAll}
                                />
                            </th>
                        ) : null}
                        {columns.map((column, index) => {
                            const active = sort?.key === column.key;
                            const ariaSort = column.sortable ? (active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none') : undefined;
                            const SortIcon = active ? (sort.direction === 'asc' ? ArrowUp : ArrowDown) : ChevronsUpDown;
                            return (
                                <th
                                    key={column.key}
                                    scope="col"
                                    aria-sort={ariaSort}
                                    style={{ top: stickyTop }}
                                    className={cx(thBase, 'max-sm:hidden', index === 0 && !selectable && 'pl-5', column.align === 'end' && 'text-right')}
                                >
                                    {column.sortable ? (
                                        <button
                                            type="button"
                                            onClick={() => toggleSort(column)}
                                            className={cx(
                                                '-mx-1 inline-flex cursor-pointer items-center gap-1 rounded-tag px-1 py-0.5',
                                                colorTransition,
                                                focusRing,
                                                active ? 'text-ink' : 'ui-hover:text-ink',
                                            )}
                                        >
                                            {column.header}
                                            <SortIcon aria-hidden="true" size={14} className={active ? 'text-brand' : 'text-ink-disabled'} />
                                        </button>
                                    ) : (
                                        column.header
                                    )}
                                </th>
                            );
                        })}
                        {hasMenu ? (
                            <th scope="col" style={{ top: stickyTop }} className={cx(thBase, 'w-12 pr-5 max-sm:hidden')}>
                                <span className="sr-only">{t.moreActions}</span>
                            </th>
                        ) : null}
                    </tr>
                </thead>

                <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:p-3">
                    {status === 'loading'
                        ? Array.from({ length: skeletonRows }, (_, r) => (
                              <tr key={`sk-${r}`} aria-hidden="true" className={cx('border-b border-line-subtle sm:last:border-b-0', rowCard)}>
                                  {selectable ? (
                                      <td className={cx(tdBase, 'pl-5 max-sm:order-1')}>
                                          <Skeleton width={16} height={16} />
                                      </td>
                                  ) : null}
                                  {columns.map((column, c) => (
                                      <td
                                          key={column.key}
                                          className={cx(
                                              tdBase,
                                              c === 0 && !selectable && 'pl-5',
                                              column === primary ? 'max-sm:order-2' : column === statusCol ? 'max-sm:order-3' : 'max-sm:order-5 max-sm:col-span-full',
                                          )}
                                      >
                                          <Skeleton width={`${[48, 70, 56, 62, 44][(c + r) % 5]}%`} />
                                      </td>
                                  ))}
                                  {hasMenu ? <td className={cx(tdBase, 'pr-5 max-sm:order-4')} /> : null}
                              </tr>
                          ))
                        : null}

                    {status === 'loading' ? (
                        <tr className="sr-only">
                            <td colSpan={colCount}>{t.loadingRows}</td>
                        </tr>
                    ) : null}

                    {stateContent ? (
                        <tr className="max-sm:block">
                            <td colSpan={colCount} className="max-sm:block">
                                {stateContent}
                            </td>
                        </tr>
                    ) : null}

                    {ready
                        ? shown.map((row) => {
                              const id = getRowId(row);
                              const isSelected = stored.has(id);
                              const name = nameOf(row);
                              return (
                                  <tr
                                      key={id}
                                      onClick={
                                          onRowClick
                                              ? (event) => {
                                                    if (event.target.closest('a,button,input,label,[role="menuitem"]')) return;
                                                    onRowClick(row);
                                                }
                                              : undefined
                                      }
                                      className={cx(
                                          'border-b border-line-subtle sm:last:border-b-0',
                                          colorTransition,
                                          rowCard,
                                          isSelected ? 'bg-brand-soft/60' : cx('ui-hover:bg-subtle', onRowClick && 'cursor-pointer'),
                                      )}
                                  >
                                      {selectable ? (
                                          <td className={cx(tdBase, 'pl-5 max-sm:order-1')}>
                                              <Checkbox aria-label={t.selectRow(name)} checked={isSelected} onChange={() => toggleRow(id)} />
                                          </td>
                                      ) : null}
                                      {columns.map((column, c) => {
                                          const content = column.cell ? column.cell(row) : row[column.key];
                                          const isPrimary = column === primary;
                                          const isStatus = column === statusCol;
                                          return (
                                              <td
                                                  key={column.key}
                                                  className={cx(
                                                      tdBase,
                                                      'text-body text-ink-2',
                                                      c === 0 && !selectable && 'pl-5',
                                                      column.align === 'end' && 'text-right tabular-nums max-sm:text-left',
                                                      isPrimary && 'text-ink max-sm:order-2',
                                                      isStatus && 'max-sm:order-3 max-sm:justify-self-end',
                                                      !isPrimary && !isStatus && 'max-sm:order-5 max-sm:col-span-full max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4',
                                                  )}
                                              >
                                                  {!isPrimary && !isStatus ? (
                                                      <span className="shrink-0 text-caption text-ink-3 sm:hidden" aria-hidden="true">
                                                          {column.header}
                                                      </span>
                                                  ) : null}
                                                  {isPrimary && onRowClick ? (
                                                      <button
                                                          type="button"
                                                          onClick={() => onRowClick(row)}
                                                          className={cx('max-w-full cursor-pointer rounded-tag text-left', colorTransition, focusRing, 'ui-hover:text-brand-strong')}
                                                      >
                                                          {content}
                                                      </button>
                                                  ) : (
                                                      <div className={cx('min-w-0 break-words', !isPrimary && !isStatus && 'max-sm:text-right')}>{content}</div>
                                                  )}
                                              </td>
                                          );
                                      })}
                                      {hasMenu ? (
                                          <td className={cx(tdBase, 'pr-5 text-right max-sm:order-4')}>
                                              <Menu label={t.rowActions(name)} items={rowMenu(row)} />
                                          </td>
                                      ) : null}
                                  </tr>
                              );
                          })
                        : null}
                </tbody>
            </table>

            {footer ? <div className="border-t border-line-subtle">{footer}</div> : null}
        </div>
    );
}
