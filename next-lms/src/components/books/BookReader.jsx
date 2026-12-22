'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
    ArrowLeft,
    Bookmark,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    CircleAlert,
    List,
    Maximize,
    Minimize,
    RotateCcw,
    Trash2,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { Menu, buttonClasses, cx, useToast } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { addBookmark, fileUrl, getBook, removeBookmark, saveProgress } from './api';
import { FIT, ZOOMS, clampPage, percentOf, relativeZoom, stepZoom, zoomLabel, zoomScale } from './model';
import { openPdf, readOutline } from './pdf';
import { b } from './strings';

const SAVE_DELAY_MS = 1500; // progress PUT is rate limited (20 / min / book)
const SIDE_MARGIN = 160; // room for the page arrows beside the page

const iconButton = cx('inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-icon ui-hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40', colorTransition, focusRing);

/**
 * L8 อ่านหนังสือ (Figma 353:34676 L8.1, 353:34752 L8.2 สารบัญ, 353:34871 L8.3
 * บุ๊กมาร์ก, 353:34991 L8.4 ซูม, 353:35082 L8.5 ไปยังหน้า, 375:2567 L8.6 กำลังเปิด,
 * 375:2650 L8.7 เปิดไม่สำเร็จ). One PDF page at a time, drawn by pdf.js from
 * Range requests; progress is saved (debounced) and bookmarks are kept on the
 * server. The outline comes from the PDF itself (the API's toc is empty in v1).
 */
export default function BookReader({ bookId, initialPage }) {
    const toast = useToast();
    const rootRef = useRef(null);
    const viewportRef = useRef(null);
    const [meta, setMeta] = useState({ status: 'loading', book: null, bookmarks: [], error: '' });
    const [doc, setDoc] = useState(null);
    const [docState, setDocState] = useState('idle'); // idle (loading) | ready | error
    const [round, setRound] = useState(0);
    const [page, setPage] = useState(1);
    const [zoom, setZoom] = useState(1);
    const [fit, setFit] = useState({ base: 1, width: 1 });
    const [panel, setPanel] = useState(null); // null | 'toc' | 'bookmarks'
    const [outline, setOutline] = useState(null);
    const [jumpOpen, setJumpOpen] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const lastSaved = useRef(null);

    // 1) book data (access, saved page, bookmarks)
    useEffect(() => {
        let live = true;
        getBook(bookId).then((res) => {
            if (!live) return;
            if (!res.ok) {
                setMeta({ status: 'error', book: null, bookmarks: [], error: res.error?.message || '' });
                return;
            }
            const { book, progress, bookmarks } = res.data;
            setMeta({ status: 'ready', book, bookmarks: Array.isArray(bookmarks) ? bookmarks : [], error: '' });
            const start = clampPage(initialPage, book.pageCount) || clampPage(progress?.lastPage, book.pageCount) || 1;
            lastSaved.current = progress?.lastPage || null;
            setPage(start);
            if (book?.title) document.title = b.metaReader(book.title);
        });
        return () => {
            live = false;
        };
    }, [bookId, initialPage, round]);

    // 2) the PDF itself (lazy pdf.js; Range requests)
    useEffect(() => {
        if (meta.status !== 'ready') return undefined;
        let live = true;
        let task = null;
        openPdf(fileUrl(bookId))
            .then((t) => {
                task = t;
                return t.promise;
            })
            .then((pdf) => {
                if (!live) return;
                setDoc(pdf);
                setDocState('ready');
                setPage((p) => Math.min(Math.max(1, p), pdf.numPages));
            })
            .catch(() => {
                if (live) setDocState('error');
            });
        return () => {
            live = false;
            task?.destroy?.();
        };
    }, [bookId, meta.status, round]);

    const total = doc?.numPages || meta.book?.pageCount || 0;
    const ready = docState === 'ready' && doc;
    const failed = meta.status === 'error' || docState === 'error';

    // 3) save progress after the page settles
    useEffect(() => {
        if (!ready || !page || page === lastSaved.current) return undefined;
        const id = window.setTimeout(() => {
            saveProgress(bookId, page).then((res) => {
                if (res.ok) lastSaved.current = page;
            });
        }, SAVE_DELAY_MS);
        return () => window.clearTimeout(id);
    }, [bookId, page, ready]);

    // outline once, when the panel first opens
    useEffect(() => {
        if (panel !== 'toc' || outline || !doc) return;
        readOutline(doc).then(setOutline);
    }, [panel, outline, doc]);

    const go = useCallback((target) => {
        setPage((current) => {
            const next = Math.min(Math.max(1, Number(target) || current), total || 1);
            return next;
        });
        viewportRef.current?.scrollTo?.({ top: 0 });
    }, [total]);

    // keyboard: ← → PageUp PageDown (not while typing)
    useEffect(() => {
        const onKey = (event) => {
            const tag = event.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) return;
            if (event.key === 'ArrowRight' || event.key === 'PageDown') go(page + 1);
            else if (event.key === 'ArrowLeft' || event.key === 'PageUp') go(page - 1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [go, page]);

    useEffect(() => {
        const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);
    const toggleFullscreen = () => {
        if (document.fullscreenElement) document.exitFullscreen?.();
        else rootRef.current?.requestFullscreen?.().catch(() => {});
    };

    const marked = meta.bookmarks.some((m) => Number(m.page) === page);
    const toggleBookmark = async () => {
        const at = page;
        if (marked) {
            const res = await removeBookmark(bookId, at);
            if (!res.ok && res.status !== 404) return toast.error(res.error?.message);
            setMeta((m) => ({ ...m, bookmarks: m.bookmarks.filter((x) => Number(x.page) !== at) }));
            return toast.success(b.bookmarkRemoved(at));
        }
        const res = await addBookmark(bookId, at);
        if (!res.ok) return toast.error(res.error?.message);
        setMeta((m) => ({ ...m, bookmarks: [...m.bookmarks.filter((x) => Number(x.page) !== at), { page: at, note: res.data?.bookmark?.note || null }].sort((x, y) => x.page - y.page) }));
        return toast.success(b.bookmarkAdded(at));
    };
    const deleteMark = async (at) => {
        const res = await removeBookmark(bookId, at);
        if (!res.ok && res.status !== 404) return toast.error(res.error?.message);
        setMeta((m) => ({ ...m, bookmarks: m.bookmarks.filter((x) => Number(x.page) !== at) }));
        return toast.success(b.bookmarkRemoved(at));
    };

    const retry = () => {
        setDoc(null);
        setDocState('idle');
        setOutline(null);
        setMeta((m) => ({ ...m, status: 'loading', error: '' }));
        setRound((n) => n + 1);
    };

    const scale = zoomScale(zoom, fit);
    const rel = relativeZoom(zoom, fit);
    const title = meta.book?.title || '';

    return (
        <div ref={rootRef} className="flex h-dvh flex-col bg-muted font-brand text-ink">
            {/* reader bar */}
            <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 sm:px-4">
                <div className="flex min-w-0 flex-1 items-center gap-2 lg:w-[420px] lg:flex-none">
                    <Link href="/books" className={iconButton} aria-label={b.back}>
                        <ArrowLeft aria-hidden="true" size={20} />
                    </Link>
                    <span className="hidden text-body font-medium text-ink sm:inline">{b.back}</span>
                </div>
                <h1 className="m-0 hidden min-w-0 flex-1 truncate text-center text-body font-semibold text-ink md:block">{title}</h1>
                <div role="toolbar" aria-label={b.toolbar} className="flex items-center justify-end gap-1 lg:w-[420px]">
                    <button type="button" className={cx(iconButton, panel && 'bg-brand-soft text-brand')} aria-pressed={Boolean(panel)} aria-label={b.panel} onClick={() => setPanel((p) => (p ? null : 'toc'))} disabled={!ready}>
                        <List aria-hidden="true" size={20} />
                    </button>
                    <span aria-hidden="true" className="mx-0.5 h-6 w-px bg-line" />
                    <button type="button" className={cx(iconButton, 'max-sm:hidden')} aria-label={b.zoomOut} onClick={() => setZoom(stepZoom(rel, -1))} disabled={!ready || rel <= ZOOMS[0]}>
                        <ZoomOut aria-hidden="true" size={20} />
                    </button>
                    <Menu
                        label={b.zoomMenu}
                        triggerContent={
                            <span className="inline-flex items-center gap-1">
                                {zoomLabel(zoom, fit)}
                                <ChevronDown aria-hidden="true" size={16} />
                            </span>
                        }
                        triggerClassName={cx('inline-flex h-9 items-center rounded-pill border border-line-input bg-surface pl-3 pr-2.5 text-body font-medium text-ink ui-hover:bg-hover', focusRing)}
                        items={[
                            { label: b.fitWidth, icon: zoom === FIT ? Check : undefined, onSelect: () => setZoom(FIT) },
                            ...ZOOMS.map((z) => ({ label: `${Math.round(z * 100)}%`, icon: zoom === z ? Check : undefined, onSelect: () => setZoom(z) })),
                        ]}
                    />
                    <button type="button" className={cx(iconButton, 'max-sm:hidden')} aria-label={b.zoomIn} onClick={() => setZoom(stepZoom(rel, 1))} disabled={!ready || rel >= ZOOMS[ZOOMS.length - 1]}>
                        <ZoomIn aria-hidden="true" size={20} />
                    </button>
                    <button type="button" className={cx(iconButton, marked && 'text-brand')} aria-pressed={marked} aria-label={marked ? b.bookmarkRemove : b.bookmarkAdd} onClick={toggleBookmark} disabled={!ready}>
                        <Bookmark aria-hidden="true" size={20} fill={marked ? 'currentColor' : 'none'} />
                    </button>
                    <button type="button" className={cx(iconButton, 'max-sm:hidden')} aria-label={fullscreen ? b.exitFullscreen : b.fullscreen} onClick={toggleFullscreen}>
                        {fullscreen ? <Minimize aria-hidden="true" size={20} /> : <Maximize aria-hidden="true" size={20} />}
                    </button>
                </div>
            </header>

            <div className="flex min-h-0 flex-1">
                {panel && ready ? (
                    <SidePanel
                        panel={panel}
                        onPanel={setPanel}
                        outline={outline}
                        bookmarks={meta.bookmarks}
                        current={page}
                        onGo={(p) => {
                            go(p);
                            if (window.innerWidth < 1024) setPanel(null);
                        }}
                        onDelete={deleteMark}
                    />
                ) : null}
                <main id="main" ref={viewportRef} className="relative min-w-0 flex-1 overflow-auto">
                    {failed ? (
                        <div className="flex min-h-full items-center justify-center p-4">
                            <div role="alert" className="flex w-full max-w-[520px] flex-col items-center gap-5 rounded-control bg-surface px-6 py-12 text-center shadow-elev-md">
                                <span aria-hidden="true" className="inline-flex size-20 items-center justify-center rounded-pill bg-danger-soft text-danger">
                                    <CircleAlert size={36} />
                                </span>
                                <p className="m-0 text-h3 text-ink">{b.openFailed}</p>
                                {meta.error ? <p className="m-0 -mt-3 text-body text-ink-2">{meta.error}</p> : null}
                                <div className="flex flex-wrap justify-center gap-3">
                                    <button type="button" onClick={retry} className={buttonClasses({ size: 'lg', pill: true })}>
                                        <RotateCcw aria-hidden="true" size={18} />
                                        {b.retry}
                                    </button>
                                    <Link href="/books" className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                                        {b.backToShelf}
                                    </Link>
                                </div>
                            </div>
                        </div>
                    ) : ready ? (
                        <PageView doc={doc} page={page} scale={scale} onFit={setFit} onPrev={() => go(page - 1)} onNext={() => go(page + 1)} total={total} />
                    ) : (
                        <PageSkeleton />
                    )}
                </main>
            </div>

            {/* progress bar */}
            <footer className="relative flex h-[72px] shrink-0 items-center justify-center gap-4 border-t border-line bg-surface px-3 sm:gap-6 sm:px-6">
                <PageJump page={page} total={total} ready={Boolean(ready)} open={jumpOpen} onOpen={setJumpOpen} onGo={(p) => { go(p); setJumpOpen(false); }} />
                <PageSlider page={page} total={total} ready={Boolean(ready)} bookmarks={meta.bookmarks} onGo={go} />
                <p className="m-0 w-[110px] shrink-0 text-body-sm font-medium text-ink-2 max-sm:hidden">{ready ? b.readPercent(percentOf(page, total)) : b.readUnknown}</p>
            </footer>
        </div>
    );
}

/** One page on a canvas at `scale`, with the round arrows beside it. */
function PageView({ doc, page, scale, onFit, onPrev, onNext, total }) {
    const canvasRef = useRef(null);
    const boxRef = useRef(null);
    const [size, setSize] = useState(null);

    // fit-width scale from the page's natural width and the viewport width
    useEffect(() => {
        const box = boxRef.current?.parentElement;
        if (!box) return undefined;
        let natural = null;
        let live = true;
        doc.getPage(page).then((p) => {
            if (!live) return;
            const v = p.getViewport({ scale: 1 });
            natural = { w: v.width, h: v.height };
            measure();
        });
        const measure = () => {
            if (!natural) return;
            const roomW = Math.max(240, box.clientWidth - (box.clientWidth >= 768 ? SIDE_MARGIN * 2 : 32));
            const roomH = Math.max(240, box.clientHeight - 36);
            const width = Math.max(0.25, Math.min(4, roomW / natural.w));
            const base = Math.max(0.25, Math.min(width, roomH / natural.h));
            onFit((prev) => (Math.abs(prev.base - base) < 0.001 && Math.abs(prev.width - width) < 0.001 ? prev : { base, width }));
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(box);
        return () => {
            live = false;
            observer?.disconnect();
        };
    }, [doc, page, onFit]);

    useEffect(() => {
        let live = true;
        let task = null;
        doc.getPage(page).then((p) => {
            if (!live || !canvasRef.current) return;
            const ratio = Math.min(2, window.devicePixelRatio || 1);
            const viewport = p.getViewport({ scale: scale * ratio });
            const canvas = canvasRef.current;
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            setSize({ w: viewport.width / ratio, h: viewport.height / ratio });
            task = p.render({ canvas, canvasContext: canvas.getContext('2d'), viewport });
            task.promise.catch(() => {});
        });
        return () => {
            live = false;
            task?.cancel?.();
        };
    }, [doc, page, scale]);

    return (
        <div ref={boxRef} className="relative flex min-h-full items-start justify-center px-4 py-[18px] md:px-[160px]">
            <canvas
                ref={canvasRef}
                role="img"
                aria-label={b.pageCanvas(page)}
                className="block rounded-[4px] bg-surface shadow-elev-md"
                style={size ? { width: size.w, height: size.h } : { width: 520, height: 735 }}
            />
            <button type="button" onClick={onPrev} disabled={page <= 1} aria-label={b.prevPage} className={cx('fixed left-3 top-1/2 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-pill border border-line bg-surface text-ink-icon shadow-elev-sm ui-hover:bg-hover disabled:opacity-40 md:absolute md:left-[calc(50%-var(--half)-112px)]', focusRing)} style={{ '--half': `${(size?.w || 520) / 2}px` }}>
                <ChevronLeft aria-hidden="true" size={24} />
            </button>
            <button type="button" onClick={onNext} disabled={page >= total} aria-label={b.nextPage} className={cx('fixed right-3 top-1/2 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-pill border border-line bg-surface text-ink-icon shadow-elev-sm ui-hover:bg-hover disabled:opacity-40 md:absolute md:right-[calc(50%-var(--half)-112px)]', focusRing)} style={{ '--half': `${(size?.w || 520) / 2}px` }}>
                <ChevronRight aria-hidden="true" size={24} />
            </button>
        </div>
    );
}

function PageSkeleton() {
    return (
        <div aria-busy="true" aria-label={b.loading} className="flex min-h-full items-start justify-center p-[18px]">
            <div className="flex h-[735px] w-full max-w-[520px] flex-col gap-3.5 rounded-[4px] bg-surface px-10 pb-8 pt-11 shadow-elev-md">
                {[30, 45, 92, 86, 70, 92, 80].map((w, i) => (
                    <span key={i} className={cx('block animate-pulse rounded-tag bg-muted motion-reduce:animate-none', i === 1 ? 'h-5' : 'h-2.5')} style={{ width: `${w}%` }} />
                ))}
                <span className="mt-2 block h-[190px] w-full animate-pulse rounded-tag bg-muted motion-reduce:animate-none" />
                {[88, 82, 60].map((w) => (
                    <span key={w} className="block h-2.5 animate-pulse rounded-tag bg-muted motion-reduce:animate-none" style={{ width: `${w}%` }} />
                ))}
            </div>
        </div>
    );
}

/** L8.2 / L8.3: outline and bookmarks. */
function SidePanel({ panel, onPanel, outline, bookmarks, current, onGo, onDelete }) {
    const tab = (id, label) => (
        <button
            type="button"
            role="tab"
            aria-selected={panel === id}
            onClick={() => onPanel(id)}
            className={cx('inline-flex h-9 items-center rounded-pill px-4 text-body font-medium', colorTransition, focusRing, panel === id ? 'bg-brand text-on-brand' : 'border border-line bg-surface text-ink-2 ui-hover:text-ink')}
        >
            {label}
        </button>
    );
    return (
        <aside aria-label={b.panel} className="flex w-[300px] shrink-0 flex-col border-r border-line bg-surface max-lg:absolute max-lg:inset-y-14 max-lg:left-0 max-lg:z-20 max-lg:shadow-elev-lg sm:w-[360px]">
            <div role="tablist" className="flex gap-2 px-4 pb-3 pt-4">
                {tab('toc', b.tabToc)}
                {tab('bookmarks', b.tabBookmarks(bookmarks.length))}
            </div>
            <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
                {panel === 'toc' ? (
                    outline === null ? (
                        <p className="m-0 px-3 py-4 text-body-sm text-ink-3">{b.loading}</p>
                    ) : outline.length ? (
                        <ul className="m-0 flex list-none flex-col p-0">
                            {outline.map((item, i) => {
                                const active = item.page && item.page <= current && (outline.slice(i + 1).find((x) => x.page)?.page || Infinity) > current;
                                return (
                                    <li key={`${item.title}-${i}`}>
                                        <button
                                            type="button"
                                            disabled={!item.page}
                                            onClick={() => onGo(item.page)}
                                            aria-current={active ? 'true' : undefined}
                                            className={cx('flex w-full items-center gap-3 rounded-control-sm py-2.5 pr-3 text-left text-body-sm', colorTransition, focusRing, active ? 'bg-brand-soft font-medium text-brand-strong' : 'text-ink ui-hover:bg-hover')}
                                            style={{ paddingLeft: 12 + item.depth * 16 }}
                                        >
                                            <span className={cx('min-w-0 flex-1', item.depth === 0 && 'font-medium')}>{item.title}</span>
                                            {item.page ? <span className="shrink-0 text-caption text-ink-3 tabular-nums">{item.page}</span> : null}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="m-0 px-3 py-4 text-body-sm text-ink-3">{b.tocEmpty}</p>
                    )
                ) : bookmarks.length ? (
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {bookmarks.map((m) => (
                            <li key={m.page} className="flex items-center gap-1 rounded-control-sm ui-hover:bg-hover">
                                <button type="button" onClick={() => onGo(m.page)} className={cx('flex min-w-0 flex-1 items-center gap-3 rounded-control-sm px-3 py-3 text-left', focusRing)}>
                                    <Bookmark aria-hidden="true" size={20} className="shrink-0 text-brand" fill="currentColor" />
                                    <span className="flex min-w-0 flex-col">
                                        <span className="text-body font-medium text-ink">{b.bookmarkPage(m.page)}</span>
                                        {m.note ? <span className="truncate text-body-sm text-ink-2">{m.note}</span> : null}
                                    </span>
                                </button>
                                <button type="button" onClick={() => onDelete(m.page)} aria-label={b.deleteBookmark(m.page)} className={cx(iconButton, 'mr-2')}>
                                    <Trash2 aria-hidden="true" size={20} />
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="m-0 px-3 py-4 text-body-sm text-ink-3">{b.bookmarksEmpty}</p>
                )}
            </div>
        </aside>
    );
}

/** L8.5: "หน้า 42 จาก 128 ⌃" opens the go-to-page box. */
function PageJump({ page, total, ready, open, onOpen, onGo }) {
    const [text, setText] = useState('');
    const [error, setError] = useState('');
    const boxRef = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const onDoc = (event) => {
            if (!boxRef.current?.contains(event.target)) onOpen(false);
        };
        const onKey = (event) => {
            if (event.key === 'Escape') onOpen(false);
        };
        document.addEventListener('pointerdown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDoc);
            document.removeEventListener('keydown', onKey);
        };
    }, [open, onOpen]);
    const submit = (event) => {
        event.preventDefault();
        const target = clampPage(text.trim(), total);
        if (!target) return setError(b.goToError(total));
        setError('');
        setText('');
        return onGo(target);
    };
    const valid = Boolean(text.trim()) && !error;
    return (
        <div ref={boxRef} className="relative shrink-0">
            <button
                type="button"
                disabled={!ready}
                aria-expanded={open}
                onClick={() => {
                    setText(String(page));
                    setError('');
                    onOpen(!open);
                }}
                className={cx('inline-flex h-10 w-[168px] items-center justify-between rounded-[6px] border bg-surface px-3 text-body font-medium text-ink disabled:cursor-default', open ? 'border-brand' : 'border-line-input', focusRing)}
            >
                {ready ? b.pageOf(page, total) : b.pageUnknown}
                <ChevronUp aria-hidden="true" size={16} className={cx('transition-transform motion-reduce:transition-none', !open && 'rotate-180')} />
            </button>
            {open ? (
                <form onSubmit={submit} noValidate className="absolute bottom-[calc(100%+12px)] left-0 z-30 flex w-[300px] flex-col gap-3 rounded-control border border-line bg-surface p-4 shadow-elev-lg">
                    <label htmlFor="book-goto" className="text-body font-medium text-ink">
                        {b.goTo}
                    </label>
                    <div className="flex items-center gap-2">
                        <input
                            id="book-goto"
                            autoFocus
                            inputMode="numeric"
                            value={text}
                            maxLength={6}
                            aria-invalid={Boolean(error)}
                            aria-describedby={error ? 'book-goto-error' : undefined}
                            onChange={(event) => {
                                const v = event.target.value.replace(/[^\d]/g, '');
                                setText(v);
                                setError(v && !clampPage(v, total) ? b.goToError(total) : '');
                            }}
                            className={cx('h-11 min-w-0 flex-1 rounded-pill border bg-surface px-3.5 text-body-lg text-ink outline-none', error ? 'border-2 border-danger' : 'border-line-input focus:border-brand')}
                        />
                        <span className="shrink-0 text-body text-ink-2">{b.goToOf(total)}</span>
                    </div>
                    {error ? (
                        <p id="book-goto-error" className="m-0 flex items-center gap-1.5 text-body-sm text-danger-ink">
                            <CircleAlert aria-hidden="true" size={16} />
                            {error}
                        </p>
                    ) : null}
                    <button type="submit" disabled={!valid} className={buttonClasses({ size: 'lg', pill: true, block: true })}>
                        {b.goToSubmit}
                    </button>
                </form>
            ) : null}
        </div>
    );
}

/** Track with the read part, bookmark ticks and a thumb; a native range input on top does the work. */
function PageSlider({ page, total, ready, bookmarks, onGo }) {
    const pct = ready && total > 1 ? ((page - 1) / (total - 1)) * 100 : 0;
    const ticks = useMemo(() => (ready && total > 1 ? bookmarks.map((m) => ({ page: m.page, at: ((m.page - 1) / (total - 1)) * 100 })) : []), [bookmarks, ready, total]);
    return (
        <div className="relative h-7 min-w-0 flex-1 max-w-[760px]">
            <span aria-hidden="true" className="absolute inset-x-0 top-[11px] h-1.5 rounded-pill bg-muted" />
            <span aria-hidden="true" className="absolute left-0 top-[11px] h-1.5 rounded-pill bg-brand" style={{ width: `${pct}%` }} />
            {ticks.map((t) => (
                <span key={t.page} aria-hidden="true" className="absolute top-0 h-2.5 w-[3px] -translate-x-1/2 rounded-[2px] bg-warn" style={{ left: `${t.at}%` }} />
            ))}
            <span aria-hidden="true" className="absolute top-[5px] size-[18px] -translate-x-1/2 rounded-pill border-2 border-surface bg-brand shadow-elev-sm" style={{ left: `${pct}%` }} />
            <input
                type="range"
                min={1}
                max={Math.max(1, total)}
                step={1}
                value={ready ? page : 1}
                disabled={!ready}
                aria-label={b.slider}
                aria-valuetext={ready ? b.pageOf(page, total) : b.pageUnknown}
                onChange={(event) => onGo(Number(event.target.value))}
                className={cx('absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default', focusRing)}
            />
        </div>
    );
}
