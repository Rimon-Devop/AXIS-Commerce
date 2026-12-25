import {
  createProductInput,
  productDetailSchema,
  productsQuery,
  productsSchema,
  productStatusInput,
  updateProductInput,
  updateVariantInput,
  variantInput,
  variantsQuery,
  variantsSchema,
} from '@axis/contracts';
import type { Api } from '../http/router';
import {
  addVariant,
  createProduct,
  getProduct,
  listProducts,
  searchVariants,
  setProductStatus,
  updateProduct,
  updateVariant,
} from '../services/catalog';

export function registerCatalogRoutes(api: Api): void {
  const response = productDetailSchema;

  api.workspace(
    'products:read',
    'get',
    '/products',
    { summary: 'Products by title', query: productsQuery, response: productsSchema },
    ({ scope, query }) => listProducts(scope, query),
  );
  api.workspace(
    'products:read',
    'get',
    '/products/:id',
    { summary: 'One product with its variants and history', response },
    ({ scope, id }) => getProduct(scope, id),
  );
  api.workspace(
    'products:read',
    'get',
    '/variants',
    { summary: 'Active variants to choose from', query: variantsQuery, response: variantsSchema },
    ({ scope, query }) => searchVariants(scope, query),
  );
  api.workspace(
    'products:write',
    'post',
    '/products',
    { summary: 'Add a product with its variants', body: createProductInput, response },
    async ({ scope, key, body }) => getProduct(scope, await createProduct(scope, key, body)),
  );
  api.workspace(
    'products:write',
    'patch',
    '/products/:id',
    { summary: 'Change product details', body: updateProductInput, response },
    async ({ scope, key, id, body }) =>
      getProduct(scope, await updateProduct(scope, key, id, body)),
  );
  api.workspace(
    'products:write',
    'post',
    '/products/:id/status',
    { summary: 'Archive or restore a product', body: productStatusInput, response },
    async ({ scope, key, id, body }) =>
      getProduct(scope, await setProductStatus(scope, key, id, body)),
  );
  api.workspace(
    'products:write',
    'post',
    '/products/:id/variants',
    { summary: 'Add a variant', body: variantInput, response },
    async ({ scope, key, id, body }) => getProduct(scope, await addVariant(scope, key, id, body)),
  );
  api.workspace(
    'products:write',
    'patch',
    '/variants/:id',
    { summary: 'Change, archive or restore a variant', body: updateVariantInput, response },
    async ({ scope, key, id, body }) =>
      getProduct(scope, await updateVariant(scope, key, id, body)),
  );
}
