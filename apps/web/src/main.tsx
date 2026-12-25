import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, useParams } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { loadSession, queryClient, SESSION_KEY } from './api';
import { Login } from './pages/login';
import { NotFound } from './pages/not-found';
import { Shell } from './shell/shell';
import { Loading, Skeleton } from './ui/states';
import './styles.css';

const Overview = lazy(() => import('./overview/page'));

/** Sends people to their first workspace, or to sign in. */
function Home() {
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  if (session.isPending) return null;
  const first = session.data?.workspaces[0];
  return <Navigate to={first ? `/app/${first.slug}/overview` : '/login'} replace />;
}

function WorkspaceHome() {
  const { workspaceSlug = '' } = useParams();
  return <Navigate to={`/app/${workspaceSlug}/overview`} replace />;
}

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
      {
        path: 'overview',
        element: (
          <Suspense
            fallback={
              <Loading label="Loading overview">
                <Skeleton className="h-96 w-full" />
              </Loading>
            }
          >
            <Overview />
          </Suspense>
        ),
      },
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
