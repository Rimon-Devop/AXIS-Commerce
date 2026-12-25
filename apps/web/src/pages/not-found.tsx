import { Link } from 'react-router';

export function NotFound() {
  return (
    <div className="p-6 sm:p-10">
      <title>Page not found · AXIS</title>
      <h1 className="text-2xl">Page not found</h1>
      <p className="mt-2 text-muted">The address may be wrong, or the page is not built yet.</p>
      <Link to="/app" className="control control-primary mt-5">
        Go to overview
      </Link>
    </div>
  );
}
