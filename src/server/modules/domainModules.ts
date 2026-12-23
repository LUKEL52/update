import { DOMAIN_MODULES, PHASE_1_CHECKLIST, ROLES } from '../../shared/constants.ts';

/**
 * Single server-side registry describing the modular monolith architecture.
 * Business logic for each domain module lives in its own folder starting in Phase 2+.
 */
export function getArchitecturalModules() {
  return DOMAIN_MODULES;
}

export function getRoleDefinitions() {
  return ROLES;
}

export function getPhase1Checklist() {
  return PHASE_1_CHECKLIST;
}
