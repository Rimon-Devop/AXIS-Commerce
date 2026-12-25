import {
  customerDetailSchema,
  customerNoteInput,
  customersQuery,
  customersSchema,
  customerTagsInput,
} from '@axis/contracts';
import type { Api } from '../http/router';
import {
  addCustomerNote,
  getCustomer,
  listCustomers,
  setCustomerTags,
} from '../services/customers';

export function registerCustomerRoutes(api: Api): void {
  const response = customerDetailSchema;

  api.workspace(
    'customers:read',
    'get',
    '/customers',
    {
      summary: 'Customers with their number of sales and net sales',
      query: customersQuery,
      response: customersSchema,
    },
    ({ scope, query }) => listCustomers(scope, query),
  );
  api.workspace(
    'customers:read',
    'get',
    '/customers/:id',
    { summary: 'One customer with orders, notes and history', response },
    ({ scope, id }) => getCustomer(scope, id),
  );
  api.workspace(
    'customers:write',
    'patch',
    '/customers/:id/tags',
    { summary: 'Replace the tags of a customer', body: customerTagsInput, response },
    async ({ scope, key, id, body }) =>
      getCustomer(scope, await setCustomerTags(scope, key, id, body)),
  );
  api.workspace(
    'customers:write',
    'post',
    '/customers/:id/notes',
    { summary: 'Add an internal note about a customer', body: customerNoteInput, response },
    async ({ scope, key, id, body }) =>
      getCustomer(scope, await addCustomerNote(scope, key, id, body)),
  );
}
