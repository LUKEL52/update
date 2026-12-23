import { PORTALS } from '../shared/constants.ts';
import type { PortalId } from '../shared/types.ts';

export const APP_CONFIG = {
  brandName: 'EDUVO',
  tagline: 'Multi-Tenant School Management SaaS',
  phaseLabel: 'Phases 2–6 · Complete SaaS Platform',
  apiBasePath: '/api',
  currencyCode: 'GHS',
  defaultTimezone: 'Africa/Accra',
  portals: PORTALS,
} as const;

export const GHANA_REGIONS = [
  'Ahafo',
  'Ashanti',
  'Bono',
  'Bono East',
  'Central',
  'Eastern',
  'Greater Accra',
  'North East',
  'Northern',
  'Oti',
  'Savannah',
  'Upper East',
  'Upper West',
  'Volta',
  'Western',
  'Western North',
] as const;

export function getPortalById(id: PortalId) {
  return PORTALS.find((portal) => portal.id === id) ?? PORTALS[0];
}
