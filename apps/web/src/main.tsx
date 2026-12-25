import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { loadSession, queryClient, SESSION_KEY } from './api';
import { Intro } from './pages/intro';
import { NotFound } from './pages/not-found';
import { NAVIGATION } from './shell/navigation';
import { useWorkspace } from './ui/page';
import { Loading, Skeleton } from './ui/states';
import './styles.css';

const Login = lazy(() => import('./pages/login'));
const loadShell = () => import('./shell/shell');
const Shell = lazy(loadShell);
const loadOverview = () => import('./overview/page');
const Overview = lazy(loadOverview);
const SalesPage = lazy(() => import('./sales/page'));
const ReportsPage = lazy(() => import('./reports/page'));
const loadOrders = () => import('./orders/list');
const OrdersPage = lazy(loadOrders);
const OrderPage = lazy(() => import('./orders/detail'));
const NewOrderPage = lazy(async () => ({ default: (await import('./orders/form')).NewOrderPage }));
const EditOrderPage = lazy(async () => ({
  default: (await import('./orders/form')).EditOrderPage,
}));
const ReturnsPage = lazy(() => import('./returns/list'));
const ReturnPage = lazy(() => import('./returns/detail'));
const FulfillmentPage = lazy(() => import('./orders/fulfillment'));
const CustomersPage = lazy(() => import('./customers/list'));
const CustomerPage = lazy(() => import('./customers/detail'));
const ShopLayout = lazy(() => import('./shop/layout'));
const ShopMissing = lazy(async () => ({ default: (await import('./shop/ui')).Missing }));
const ShopPage = lazy(() => import('./shop/catalog'));
const ShopProductPage = lazy(() => import('./shop/product'));
const CartPage = lazy(() => import('./shop/cart-page'));
const CheckoutPage = lazy(() => import('./shop/checkout'));
const ReceiptPage = lazy(() => import('./shop/receipt'));
const ProductsPage = lazy(() => import('./products/list'));
const ProductPage = lazy(() => import('./products/detail'));
const NewProductPage = lazy(() => import('./products/new'));
const InventoryPage = lazy(() => import('./inventory/list'));
const MovementsPage = lazy(() => import('./inventory/movements'));
const EventsPage = lazy(() => import('./marketing/events'));
const FunnelPage = lazy(() => import('./marketing/funnel'));
const SourcesPage = lazy(() => import('./marketing/sources'));
const IntegrationsPage = lazy(() => import('./integrations/list'));
const IntegrationPage = lazy(() => import('./integrations/detail'));
const ImportsPage = lazy(() => import('./integrations/imports'));
const ImportPage = lazy(() => import('./integrations/import'));
const ActivityPage = lazy(() => import('./activity/list'));
const JobPage = lazy(() => import('./activity/job'));
const AutomationsPage = lazy(() => import('./automations/page'));
const SettingsPage = lazy(() => import('./settings/general'));
const TeamPage = lazy(() => import('./settings/team'));
const AuditPage = lazy(() => import('./settings/audit'));
const AccountPage = lazy(() => import('./settings/account'));
const InvitePage = lazy(() => import('./pages/invite'));
const LocationsPage = lazy(() => import('./inventory/locations'));

/** Sends people to their first workspace, or to sign in. */
function Home() {
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  if (session.isPending) return null;
  const first = session.data?.workspaces[0];
  return <Navigate to={first ? `/app/${first.slug}` : '/login'} replace />;
}

/** The first screen this role can use. */
function WorkspaceHome() {
  const { workspace } = useWorkspace();
  const first = NAVIGATION.find((item) => workspace.permissions.includes(item.permission));
  return <Navigate to={first?.path ?? 'overview'} replace />;
}

/** Keeps the chosen store. */
function MarketingHome() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: 'events', search }} replace />;
}

const page = (label: string, element: ReactNode) => (
  <Suspense
    fallback={
      <Loading label={`Loading ${label}`}>
        <Skeleton className="h-96 w-full" />
      </Loading>
    }
  >
    {element}
  </Suspense>
);

const router = createBrowserRouter([
  { path: '/', element: <Intro /> },
  { path: '/app', element: <Home /> },
  { path: '/login', element: page('sign in', <Login />) },
  { path: '/demo', element: page('sign in', <Login />) },
  { path: '/accept-invite', element: page('the invitation', <InvitePage />) },
  {
    path: '/app/:workspaceSlug',
    element: page('the workspace', <Shell />),
    children: [
      { index: true, element: <WorkspaceHome /> },
      { path: 'overview', element: page('overview', <Overview />) },
      { path: 'sales', element: page('sales', <SalesPage />) },
      { path: 'reports', element: page('reports', <ReportsPage />) },
      { path: 'orders', element: page('orders', <OrdersPage />) },
      { path: 'orders/new', element: page('the form', <NewOrderPage />) },
      { path: 'orders/:id', element: page('order', <OrderPage />) },
      { path: 'orders/:id/edit', element: page('the form', <EditOrderPage />) },
      { path: 'fulfillment', element: page('the queue', <FulfillmentPage />) },
      { path: 'returns', element: page('returns', <ReturnsPage />) },
      { path: 'returns/:id', element: page('return', <ReturnPage />) },
      { path: 'customers', element: page('customers', <CustomersPage />) },
      { path: 'customers/:id', element: page('customer', <CustomerPage />) },
      { path: 'products', element: page('products', <ProductsPage />) },
      { path: 'products/new', element: page('the form', <NewProductPage />) },
      { path: 'products/:id', element: page('product', <ProductPage />) },
      { path: 'inventory', element: page('inventory', <InventoryPage />) },
      { path: 'inventory/movements', element: page('movements', <MovementsPage />) },
      { path: 'inventory/locations', element: page('locations', <LocationsPage />) },
      { path: 'marketing', element: <MarketingHome /> },
      { path: 'marketing/events', element: page('events', <EventsPage />) },
      { path: 'marketing/funnel', element: page('the funnel', <FunnelPage />) },
      { path: 'marketing/pixels', element: page('sources', <SourcesPage />) },
      { path: 'integrations', element: page('integrations', <IntegrationsPage />) },
      { path: 'integrations/imports', element: page('imports', <ImportsPage />) },
      { path: 'integrations/imports/:id', element: page('the file', <ImportPage />) },
      { path: 'integrations/:id', element: page('the integration', <IntegrationPage />) },
      { path: 'activity', element: page('activity', <ActivityPage />) },
      { path: 'activity/:id', element: page('the job', <JobPage />) },
      { path: 'automations', element: page('automations', <AutomationsPage />) },
      { path: 'settings', element: page('settings', <SettingsPage />) },
      { path: 'settings/stores', element: <Navigate to="../settings" replace /> },
      { path: 'settings/team', element: page('the team', <TeamPage />) },
      { path: 'settings/audit-log', element: page('the audit log', <AuditPage />) },
      { path: 'settings/preferences', element: page('your account', <AccountPage />) },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    path: '/shop/:storeSlug',
    element: page('the shop', <ShopLayout />),
    children: [
      { index: true, element: page('products', <ShopPage />) },
      { path: 'products/:productSlug', element: page('product', <ShopProductPage />) },
      { path: 'cart', element: page('cart', <CartPage />) },
      { path: 'checkout', element: page('checkout', <CheckoutPage />) },
      { path: 'order/:receiptToken', element: page('receipt', <ReceiptPage />) },
      { path: '*', element: page('page', <ShopMissing />) },
    ],
  },
  { path: '*', element: <NotFound /> },
]);

/** The screens people start on. Their code is fetched while the session is still being checked. */
if (location.pathname.startsWith('/app/')) {
  void queryClient.prefetchQuery({ queryKey: SESSION_KEY, queryFn: loadSession });
  void loadShell();
  if (/\/overview$/.test(location.pathname)) void loadOverview();
  if (/\/orders$/.test(location.pathname)) void loadOrders();
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
