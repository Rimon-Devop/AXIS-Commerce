import { NavLink } from 'react-router';
import type { Permission } from '@axis/contracts/permissions';
import { useWorkspace } from '../ui/page';

const TABS: [string, string, Permission][] = [
  ['settings', 'Workspace', 'workspace:read'],
  ['settings/team', 'Team', 'team:read'],
  ['settings/audit-log', 'Audit log', 'audit:read'],
  ['settings/preferences', 'Your account', 'workspace:read'],
];

export function SettingsTabs() {
  const { app, can } = useWorkspace();
  return (
    <nav aria-label="Settings" className="flex gap-5 overflow-x-auto border-b border-rule">
      {TABS.filter(([, , permission]) => can(permission)).map(([path, label]) => (
        <NavLink
          key={path}
          end
          to={`${app}/${path}`}
          className="tab -mb-px inline-flex items-center"
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
