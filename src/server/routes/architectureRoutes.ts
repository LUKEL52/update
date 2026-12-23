import { Router } from 'express';
import {
  getArchitecturalModules,
  getPhase1Checklist,
  getRoleDefinitions,
} from '../modules/domainModules.ts';

export function createArchitectureRouter() {
  const router = Router();

  router.get('/modules', (_req, res) => {
    res.status(200).json({ data: getArchitecturalModules() });
  });

  router.get('/roles', (_req, res) => {
    res.status(200).json({ data: getRoleDefinitions() });
  });

  router.get('/phase1-status', (_req, res) => {
    res.status(200).json({ data: getPhase1Checklist() });
  });

  return router;
}
