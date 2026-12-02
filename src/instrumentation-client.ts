// A provider's automatic listeners are scoped to a document. Give the next event
// or private route a clean document before a previous organiser can measure it.
import { leaveTrackedPage } from '@/lib/marketing-tracking/document-scope';

export function onRouterTransitionStart(url: string, type: 'push' | 'replace' | 'traverse') {
    leaveTrackedPage(url, type);
}
