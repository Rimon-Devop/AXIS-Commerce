import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router';
import type { Permission } from '@axis/contracts/permissions';
import type { ShellContext } from '../shell/shell';
import { Empty } from './states';

export function useWorkspace() {
  const { workspace } = useOutletContext<ShellContext>();
  return {
    workspace,
    api: `/workspaces/${workspace.slug}`,
    app: `/app/${workspace.slug}`,
    can: (permission: Permission) => workspace.permissions.includes(permission),
  };
}

interface HeaderProps {
  title: string;
  /** Tags or similar beside the title. */
  mark?: ReactNode;
  detail?: ReactNode;
  back?: { to: string; label: string };
  children?: ReactNode;
}
export function PageHeader({ title, mark, detail, back, children }: HeaderProps) {
  const { workspace } = useWorkspace();
  return (
    <div>
      <title>{`${title} · ${workspace.name} · AXIS`}</title>
      {back && (
        <Link
          to={back.to}
          className="link -ml-1 inline-flex min-h-8 items-center gap-0.5 max-sm:min-h-11"
        >
          <ChevronLeft size={16} aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="mr-auto min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-[23px] leading-tight break-words sm:text-[26px]">{title}</h1>
            {mark}
          </div>
          {detail && <p className="mt-1 text-muted">{detail}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2 max-sm:w-full">{children}</div>}
      </div>
    </div>
  );
}

/** Shown instead of a page the role cannot open. */
export function NoAccess({ title, what }: { title: string; what: string }) {
  return (
    <div className="space-y-5">
      <PageHeader title={title} />
      <div className="max-w-xl rounded-panel border border-line bg-panel">
        <Empty title={`Your role does not include ${what}`}>
          Ask the workspace owner if you need it.
        </Empty>
      </div>
    </div>
  );
}
