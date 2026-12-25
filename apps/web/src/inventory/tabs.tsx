import { NavLink } from 'react-router';
import { useWorkspace } from '../ui/page';

const TABS = [
  ['inventory', 'Stock'],
  ['inventory/movements', 'Movements'],
  ['inventory/locations', 'Locations'],
] as const;

export function InventoryTabs({ store }: { store: string }) {
  const { app } = useWorkspace();
  return (
    <nav aria-label="Inventory" className="flex gap-5 border-b border-rule">
      {TABS.map(([path, label]) => (
        <NavLink
          key={path}
          end
          to={`${app}/${path}?store=${store}`}
          className="tab -mb-px inline-flex items-center"
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
