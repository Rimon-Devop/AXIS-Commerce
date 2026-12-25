import {
  completeReturnInput,
  receiveReturnInput,
  rejectReturnInput,
  requestReturnInput,
  returnDetailSchema,
  returnsQuery,
  returnsSchema,
  versionInput,
} from '@axis/contracts';
import type { Api } from '../http/router';
import {
  approveReturn,
  completeReturn,
  getReturn,
  listReturns,
  receiveReturn,
  rejectReturn,
  requestReturn,
} from '../services/returns';

export function registerReturnRoutes(api: Api): void {
  const response = returnDetailSchema;

  api.workspace(
    'returns:read',
    'get',
    '/returns',
    { summary: 'Returns, newest first', query: returnsQuery, response: returnsSchema },
    ({ scope, query }) => listReturns(scope, query),
  );
  api.workspace(
    'returns:read',
    'get',
    '/returns/:id',
    { summary: 'One return with its history', response },
    ({ scope, id }) => getReturn(scope, id),
  );
  api.workspace(
    'returns:request',
    'post',
    '/orders/:id/returns',
    { summary: 'Request a return', body: requestReturnInput, response },
    async ({ scope, key, id, body }) => getReturn(scope, await requestReturn(scope, key, id, body)),
  );
  api.workspace(
    'returns:decide',
    'post',
    '/returns/:id/approve',
    { summary: 'Approve a return', body: versionInput, response },
    async ({ scope, key, id, body }) => getReturn(scope, await approveReturn(scope, key, id, body)),
  );
  api.workspace(
    'returns:decide',
    'post',
    '/returns/:id/reject',
    { summary: 'Reject a return with a reason', body: rejectReturnInput, response },
    async ({ scope, key, id, body }) => getReturn(scope, await rejectReturn(scope, key, id, body)),
  );
  api.workspace(
    'returns:receive',
    'post',
    '/returns/:id/receive',
    { summary: 'Record what came back and where', body: receiveReturnInput, response },
    async ({ scope, key, id, body }) => getReturn(scope, await receiveReturn(scope, key, id, body)),
  );
  api.workspace(
    'returns:decide',
    'post',
    '/returns/:id/complete',
    { summary: 'Record the simulated refund', body: completeReturnInput, response },
    async ({ scope, key, id, body }) =>
      getReturn(scope, await completeReturn(scope, key, id, body)),
  );
}
