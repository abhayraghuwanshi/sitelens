import { formatDate } from '@shared/format.js';

// "2026-12-30" as a graph's axis has it.
export const dayLabel = (iso) => formatDate(iso.replaceAll('-', ''));
