import {
  adjustInput,
  recordRef,
  createLocationInput,
  inventoryQuery,
  inventorySchema,
  locationsSchema,
  movementsQuery,
  movementsSchema,
  receiveInput,
  reconciliationSchema,
  reorderPointInput,
  storeQuery,
  transferInput,
  updateLocationInput,
} from '@axis/contracts';
import type { Api } from '../http/router';
import {
  adjustStock,
  createLocation,
  listInventory,
  listLocations,
  listMovements,
  receiveStock,
  reconcile,
  setReorderPoint,
  transferStock,
  updateLocation,
} from '../services/inventory';

export function registerInventoryRoutes(api: Api): void {
  api.workspace(
    'inventory:read',
    'get',
    '/inventory',
    { summary: 'Stock by product and location', query: inventoryQuery, response: inventorySchema },
    ({ scope, query }) => listInventory(scope, query),
  );
  api.workspace(
    'inventory:read',
    'get',
    '/inventory/movements',
    { summary: 'Stock ledger, newest first', query: movementsQuery, response: movementsSchema },
    ({ scope, query }) => listMovements(scope, query),
  );
  api.workspace(
    'inventory:read',
    'get',
    '/inventory/reconciliation',
    {
      summary: 'Compare balances with the ledger',
      query: storeQuery,
      response: reconciliationSchema,
    },
    ({ scope, query }) => reconcile(scope, query),
  );
  api.workspace(
    'inventory:write',
    'post',
    '/inventory/receive',
    { summary: 'Receive stock at a location', body: receiveInput, response: recordRef },
    async ({ scope, key, body }) => ({ id: await receiveStock(scope, key, body) }),
  );
  api.workspace(
    'inventory:write',
    'post',
    '/inventory/adjust',
    { summary: 'Correct on hand stock', body: adjustInput, response: recordRef },
    async ({ scope, key, body }) => ({ id: await adjustStock(scope, key, body) }),
  );
  api.workspace(
    'inventory:write',
    'post',
    '/inventory/transfer',
    { summary: 'Move stock between locations', body: transferInput, response: recordRef },
    async ({ scope, key, body }) => ({ id: await transferStock(scope, key, body) }),
  );
  api.workspace(
    'inventory:write',
    'patch',
    '/inventory/:id',
    { summary: 'Change a reorder point', body: reorderPointInput, response: recordRef },
    async ({ scope, key, id, body }) => ({ id: await setReorderPoint(scope, key, id, body) }),
  );
  api.workspace(
    'inventory:read',
    'get',
    '/locations',
    { summary: 'Locations in selling order', response: locationsSchema },
    ({ scope }) => listLocations(scope),
  );
  api.workspace(
    'locations:write',
    'post',
    '/locations',
    { summary: 'Add a location', body: createLocationInput, response: recordRef },
    async ({ scope, key, body }) => ({ id: await createLocation(scope, key, body) }),
  );
  api.workspace(
    'locations:write',
    'patch',
    '/locations/:id',
    {
      summary: 'Rename, close or reopen a location',
      body: updateLocationInput,
      response: recordRef,
    },
    async ({ scope, key, id, body }) => ({ id: await updateLocation(scope, key, id, body) }),
  );
}
