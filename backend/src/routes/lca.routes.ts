import { Router, Request, Response } from 'express';
import { sendSuccess, sendError } from '../middleware/error.middleware';
import { authMiddleware, AuthenticatedRequest, requireRole } from '../middleware/auth.middleware';
import * as lca from '../services/lca.service';
import { parsePlaybookWithAi, playbookAiStatus } from '../services/lca-playbook-ai.service';

// LCA Dashboard API. Admin only.
const router = Router();
router.use(authMiddleware, requireRole('admin'));

const userOf = (req: Request) => (req as AuthenticatedRequest).user?.email ?? 'unknown';

function handle(work: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      sendSuccess(res, await work(req));
    } catch (error: any) {
      if (error instanceof lca.LcaInputError) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      console.error('LCA request failed:', error);
      sendError(res, 'LCA request failed', 500, error.message);
    }
  };
}

function idOf(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new lca.LcaInputError('Invalid id');
  return id;
}

const param = (req: Request, key: string) => String(req.params[key]);

router.get('/data/:dataset', handle((req) => lca.getDataset(param(req, 'dataset'))));
router.put('/data/:dataset', handle(async (req) => ({
  count: await lca.replaceDataset(param(req, 'dataset'), req.body?.rows, req.body?.fileName, userOf(req)),
})));
router.get('/imports', handle(() => lca.getImportLog()));
router.post('/import-lists', handle((req) => lca.importLists(req.body?.lists, userOf(req))));

router.get('/playbooks/ai-status', handle(async () => playbookAiStatus()));
router.post('/playbooks/ai-parse', handle((req) => parsePlaybookWithAi(req.body)));

router.get('/records/:name', handle((req) => lca.listRecords(param(req, 'name'))));
router.post('/records/:name', handle((req) => lca.createRecord(param(req, 'name'), req.body, userOf(req))));
router.post('/records/:name/bulk', handle((req) =>
  lca.bulkRecords(param(req, 'name'), req.body?.create ?? [], req.body?.remove ?? [], userOf(req))));
router.put('/records/:name/:id', handle(async (req) => {
  const row = await lca.updateRecord(param(req, 'name'), idOf(req), req.body, userOf(req));
  if (!row) throw new lca.LcaInputError('That record no longer exists');
  return row;
}));
router.delete('/records/:name/:id', handle((req) => lca.deleteRecord(param(req, 'name'), idOf(req))));

export default router;
