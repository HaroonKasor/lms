export function articleSummary(article) {
    return { slug: article.slug, title: article.title, order: article.sortOrder, popular: article.popular, updatedAt: article.updatedAt };
}

export function safeSnippet(body, query, maxLength = 180) {
    const text = String(body || '').replace(/\s+/g, ' ').trim(); const needle = String(query || '').toLocaleLowerCase(); const lower = text.toLocaleLowerCase(); const found = lower.indexOf(needle);
    const start = Math.max(0, found - 60); const end = Math.min(text.length, Math.max(found + needle.length + 80, start + maxLength)); const prefix = start ? '…' : ''; const snippet = `${prefix}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
    const offset = prefix.length + found - start; return { snippet, matchStart: Math.max(0, offset), matchEnd: Math.max(0, offset + needle.length) };
}
