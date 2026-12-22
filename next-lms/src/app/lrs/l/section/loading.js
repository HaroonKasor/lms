import LoadScreen from '@/components/ui/LoadScreen';

// This legacy client page reads useSearchParams() without its own Suspense
// boundary; it used to sit under the root loading.js. The boundary now lives
// here only, so pages that call notFound() are no longer streamed (real 404s).
export default function Loading() {
    return <LoadScreen text="Loading..." variant="minimal" />;
}
