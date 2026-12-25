import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { loadSession, queryClient, SESSION_KEY } from './api';
import { Login } from './pages/login';
import { NotFound } from './pages/not-found';
import { NAVIGATION } from './shell/navigation';
import { Shell } from './shell/shell';
import { useWorkspace } from './ui/page';
import { Loading, Skeleton } from './ui/states';
import './styles.css';

const Overview = lazy(() => import('./overview/page'));
const OrdersPage = lazy(() => import('./orders/list'));
const OrderPage = lazy(() => import('./orders/detail'));
const NewOrderPage = lazy(async () => ({ default: (await import('./orders/form')).NewOrderPage }));
const EditOrderPage = lazy(async () => ({
  default: (await import('./orders/form')).EditOrderPage,
}));
const FulfillmentPage = lazy(() => import('./orders/fulfillment'));
const CustomersPage = lazy(() => import('./customers/list'));
const CustomerPage = lazy(() => import('./customers/detail'));
const ProductsPage = lazy(() => import('./products/list'));
const ProductPage = lazy(() => import('./products/detail'));
const NewProductPage = lazy(() => import('./products/new'));
const InventoryPage = lazy(() => import('./inventory/list'));
const MovementsPage = lazy(() => import('./inventory/movements'));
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
  { path: '/', element: <Home /> },
  { path: '/app', element: <Home /> },
  { path: '/login', element: <Login /> },
  { path: '/demo', element: <Login /> },
  {
    path: '/app/:workspaceSlug',
    element: <Shell />,
    children: [
      { index: true, element: <WorkspaceHome /> },
      { path: 'overview', element: page('overview', <Overview />) },
      { path: 'orders', element: page('orders', <OrdersPage />) },
      { path: 'orders/new', element: page('the form', <NewOrderPage />) },
      { path: 'orders/:id', element: page('order', <OrderPage />) },
      { path: 'orders/:id/edit', element: page('the form', <EditOrderPage />) },
      { path: 'fulfillment', element: page('the queue', <FulfillmentPage />) },
      { path: 'customers', element: page('customers', <CustomersPage />) },
      { path: 'customers/:id', element: page('customer', <CustomerPage />) },
      { path: 'products', element: page('products', <ProductsPage />) },
      { path: 'products/new', element: page('the form', <NewProductPage />) },
      { path: 'products/:id', element: page('product', <ProductPage />) },
      { path: 'inventory', element: page('inventory', <InventoryPage />) },
      { path: 'inventory/movements', element: page('movements', <MovementsPage />) },
      { path: 'inventory/locations', element: page('locations', <LocationsPage />) },
      { path: '*', element: <NotFound /> },
    ],
  },
  { path: '*', element: <NotFound /> },
]);

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
