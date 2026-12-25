import {
  exportInput,
  exportsSchema,
  reportQuery,
  reportSchema,
  salesChannelsSchema,
  salesProductsQuery,
  salesProductsSchema,
  salesQuery,
  salesSummarySchema,
  salesTrendQuery,
  salesTrendSchema,
} from '@axis/contracts';
import { csvFileSchema, type Api } from '../http/router';
import { exportReport, getReport, listExports } from '../services/reports';
import {
  getSalesChannels,
  getSalesProducts,
  getSalesSummary,
  getSalesTrend,
} from '../services/sales';

export function registerReportRoutes(api: Api): void {
  api.workspace(
    'reports:read',
    'get',
    '/sales/summary',
    {
      summary: 'Gross to net sales with the previous period',
      query: salesQuery,
      response: salesSummarySchema,
    },
    ({ scope, query }) => getSalesSummary(scope, query),
  );
  api.workspace(
    'reports:read',
    'get',
    '/sales/trend',
    {
      summary: 'Sales per day or week with the previous period',
      query: salesTrendQuery,
      response: salesTrendSchema,
    },
    ({ scope, query }) => getSalesTrend(scope, query),
  );
  api.workspace(
    'reports:read',
    'get',
    '/sales/channels',
    { summary: 'Every channel compared', query: salesQuery, response: salesChannelsSchema },
    ({ scope, query }) => getSalesChannels(scope, query),
  );
  api.workspace(
    'reports:read',
    'get',
    '/sales/products',
    { summary: 'Variants sold', query: salesProductsQuery, response: salesProductsSchema },
    ({ scope, query }) => getSalesProducts(scope, query),
  );
  api.workspace(
    'reports:read',
    'get',
    '/reports/table',
    {
      summary: 'One report as a table. Orders also need orders:read',
      query: reportQuery,
      response: reportSchema,
    },
    ({ scope, query }) => getReport(scope, query),
  );
  api.workspace(
    'reports:export',
    'get',
    '/reports/exports',
    { summary: 'The latest files taken', response: exportsSchema },
    ({ scope }) => listExports(scope),
  );
  api.workspace(
    'reports:export',
    'post',
    '/reports/exports',
    {
      summary: 'The same report as a CSV file. Orders also need orders:read',
      body: exportInput,
      response: csvFileSchema,
      file: true,
    },
    ({ scope, body, key }) => exportReport(scope, key, body),
  );
}
