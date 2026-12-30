// GA4 runReport with at most a few requests in flight per property.
//
// Google allows about 10 concurrent Data API requests per property and answers
// the rest with a quota error. Pages fan out many reports at once (Outcomes
// alone can send 15+), so they queue here instead. The queue is per process, so
// on the hosted server it also covers several users reading the same property.

import { runReport as gaRunReport } from '../shared/sitelens/ga4.js';
import { createLanes } from './lanes.mjs';

export const MAX_PER_PROPERTY = 5;

const propertyKey = (propertyId) => String(propertyId || '').replace(/^properties\//, '').trim();
const inLane = createLanes(MAX_PER_PROPERTY);

export const runReport = (args) => inLane(propertyKey(args?.propertyId), () => gaRunReport(args));
