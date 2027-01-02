import type { DentayaIconName } from '../app/DentayaIcon';
import { canAccessWorkspaceRoute, type WorkspaceAuthority } from '../../electron/workspace-policy.cjs';
import workspacePolicy from '../../electron/workspace-policy.json';

export type ModuleFolderLabel = 'clinic' | 'records' | 'planning' | 'scans' | 'lab' | 'design' | 'production' | 'delivery' | 'management' | 'work' | 'team' | 'workspace' | 'communication' | 'tools' | 'system';
export type ModuleDestination = { kind: 'module'; href: string; label: string; icon: DentayaIconName; english?: string; keywords?: string };
export type ModuleFolder = { kind: 'folder'; id: string; label: ModuleFolderLabel; children: ModuleNode[] };
export type ModuleNode = ModuleDestination | ModuleFolder;

const destination = (href: string, label: string, icon: DentayaIconName): ModuleDestination => ({ kind: 'module', href, label, icon });
const folder = (id: string, label: ModuleFolderLabel, children: ModuleNode[]): ModuleFolder => ({ kind: 'folder', id, label, children });
const named = (href: string, label: string, english: string, icon: DentayaIconName, keywords?: string): ModuleDestination => ({
  ...destination(href, label, icon), english, keywords,
});

// One destination catalog serves the desktop menu and the existing CAD module command.
export const MODULE_TREE: ModuleFolder[] = [
  folder('clinic', 'clinic', [
    folder('clinic/records', 'records', [destination('/patients', 'Hastalar', 'patient'), destination('/cases', 'Vakalar', 'case')]),
    folder('clinic/planning', 'planning', [destination('/appointments', 'Randevular', 'calendar')]),
    folder('clinic/scans', 'scans', [destination('/scans', 'Taramalar', 'scan'), destination('/scan-studio', 'Tarama stüdyosu', 'scan')]),
    destination('/clinic', 'Klinik', 'clinic'),
  ]),
  folder('lab', 'lab', [
    folder('lab/design', 'design', [destination('/design', 'CAD çalışma alanı', 'design'), destination('/cad-library', 'Form kütüphanesi', 'design')]),
    folder('lab/production', 'production', [destination('/labs', 'Laboratuvar', 'lab'), destination('/training', 'Demo ve eğitim', 'guide')]),
    folder('lab/delivery', 'delivery', [destination('/logistics', 'Teslimatlar', 'logistics')]),
  ]),
  folder('management', 'management', [
    folder('management/work', 'work', [destination('/operations', 'İş takibi', 'shield'), destination('/finance', 'Finans', 'finance')]),
    folder('management/team', 'team', [destination('/team', 'Ekip', 'team')]),
  ]),
  folder('workspace', 'workspace', [
    destination('/workspace', 'Genel bakış', 'home'),
    destination('/ai', 'AYA çalışma asistanı', 'ai'),
    folder('workspace/communication', 'communication', [destination('/messages', 'Mesajlar', 'message'), destination('/notifications', 'Bildirimler', 'notification'), destination('/community', 'Topluluk', 'team')]),
    folder('workspace/tools', 'tools', [
      destination('/settings', 'Ayarlar', 'settings'),
      folder('workspace/tools/system', 'system', [destination('/pilot-flow', 'Doğrulama kayıtları', 'shield'), destination('/pilot-check', 'Sistem Kontrolü', 'guide'), destination('/ops-health', 'Operasyon Sağlığı', 'shield'), destination('/release-check', 'RC Kontrolü', 'guide')]),
    ]),
  ]),
];

const established = new Map(moduleDestinations(MODULE_TREE).map(node => [node.href, node]));
const existing = (href: string) => established.get(href)!;
const managerTools = folder('workspace/tools/system', 'system', [
  existing('/pilot-flow'), existing('/pilot-check'), existing('/release-check'),
]);
const courierViews = [
  named('/logistics?view=tasks', 'Görevlerim', 'My tasks', 'case'),
  named('/logistics?view=pickups', 'Alınacak Paketler', 'Pickups', 'package'),
  named('/logistics?view=deliveries', 'Teslimatlar', 'Deliveries', 'logistics'),
  named('/logistics?view=map', 'Rota ve Harita', 'Route and map', 'route'),
  named('/logistics?view=history', 'Gönderi Geçmişi', 'Shipment history', 'history'),
];

export function workspaceModuleTree(workspace: WorkspaceAuthority | null): ModuleNode[] {
  if (!workspace) return [
    named('/demo', 'Yerel araçlar', 'Local tools', 'home'),
    named('/ai', 'Yerel AYA', 'Local AYA', 'ai'),
    existing('/settings'),
  ];
  const home = named(workspacePolicy[workspace.type].home, 'Ana Sayfa', 'Home', 'home');
  const communication = [workspace.type === 'academic'
    ? named('/messages', 'Yorumlar', 'Comments', 'message') : existing('/messages'), existing('/notifications')];
  const settings = existing('/settings');
  if (workspace.type === 'courier') {
    const manager = workspace.role === 'owner' || workspace.role === 'admin';
    const views = manager
      ? [named('/logistics?view=tasks', 'Gönderi Yönetimi', 'Shipment management', 'case'), ...courierViews.slice(1),
        named('/logistics?view=dispatch', 'Görev Atama', 'Dispatch', 'team'), existing('/team'), existing('/ops-health')]
      : workspace.role === 'courier' ? courierViews : [];
    return filterAllowed([home, ...views, named('/messages', 'Gönderi notları', 'Shipment notes', 'message'), existing('/notifications'),
      named('/ai', 'AYA Logistics', 'AYA Logistics', 'ai'), settings], workspace);
  }
  const scans = folder(workspace.type === 'clinic' ? 'clinic/scans' : 'lab/scans', 'scans', [
    existing('/scan-studio'), existing('/scans'),
  ]);
  const area: Record<Exclude<WorkspaceAuthority['type'], 'courier'>, ModuleNode[]> = {
    clinic: [
      named('/workspace', 'Klinik İş Yöneticisi', 'Clinic Work Manager', 'case'),
      existing('/patients'), existing('/appointments'), existing('/cases'), scans,
      named('/twin', 'Dijital model', 'Digital model', 'scan'),
      named('/labs', 'Laboratuvar ağı', 'Laboratory network', 'lab'),
      existing('/operations'), existing('/finance'), named('/logistics', 'Gönderi takibi', 'Shipment tracking', 'logistics'),
    ],
    laboratory: [
      named('/lab', 'İş Yöneticisi', 'Work Manager', 'case'),
      existing('/cases'), named('/design', 'DentAYA CAD', 'DentAYA CAD', 'design', 'design marjin STL'),
      scans, existing('/cad-library'), named('/labs', 'Laboratuvar ağı', 'Laboratory network', 'lab'),
      named('/operations', 'Üretim takibi', 'Production tracking', 'shield'),
      existing('/finance'), named('/logistics', 'Gönderi takibi', 'Shipment tracking', 'logistics'),
    ],
    academic: [named('/training', 'Eğitim vakaları', 'Training cases', 'guide')],
  };
  return filterAllowed([
    home,
    ...area[workspace.type].filter(node => node.kind === 'folder' || node.href !== home.href),
    ...communication, named('/community', 'Forum', 'Forum', 'team'), named('/ai', 'AYA AI', 'AYA AI', 'ai'),
    existing('/team'), existing('/ops-health'), settings, managerTools,
  ], workspace);
}

function filterAllowed(nodes: ModuleNode[], workspace: WorkspaceAuthority): ModuleNode[] {
  return nodes.flatMap<ModuleNode>(node => {
    if (node.kind === 'module') return canAccessWorkspaceRoute(workspace, node.href) ? [node] : [];
    const children = filterAllowed(node.children, workspace);
    return children.length ? [{ ...node, children }] : [];
  });
}

export function moduleDestinationLabel(node: ModuleDestination, locale: string, translate: (value: string) => string) {
  if (locale === 'tr') return node.label;
  const translated = translate(node.label);
  return translated !== node.label ? translated : node.english ?? translated;
}

export function isCurrentModule(pathname: string, href: string) {
  const [path, query] = pathname.split('?');
  const [target, parameters] = href.split('?');
  if (target === '/logistics') {
    const view = new URLSearchParams(query).get('view');
    return path === target && (parameters ? view === new URLSearchParams(parameters).get('view') : !view || view === 'home');
  }
  return path === target || path.startsWith(target + '/') || (target === '/design' && path === '/cad');
}

export function moduleAncestorIds(nodes: ModuleNode[], pathname: string): string[] {
  for (const node of nodes) {
    if (node.kind === 'folder' && moduleDestinations(node.children).some(child => isCurrentModule(pathname, child.href))) {
      return [node.id, ...moduleAncestorIds(node.children, pathname)];
    }
  }
  return [];
}

export function moduleDestinations(nodes: ModuleNode[]): ModuleDestination[] {
  return nodes.flatMap(node => node.kind === 'module' ? [node] : moduleDestinations(node.children));
}

export function moduleFolderIds(nodes: ModuleNode[]): string[] {
  return nodes.flatMap(node => node.kind === 'folder' ? [node.id, ...moduleFolderIds(node.children)] : []);
}

export function normalizeModuleQuery(value: string) {
  return value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').trim();
}

export function filterModuleTree(nodes: ModuleNode[], query: string, label: (node: ModuleNode) => string): ModuleNode[] {
  const search = normalizeModuleQuery(query);
  if (!search) return nodes;
  return nodes.flatMap(node => {
    const ownLabel = node.kind === 'module' ? `${label(node)} ${node.label} ${node.keywords ?? ''}` : label(node);
    if (normalizeModuleQuery(ownLabel).includes(search)) return [node];
    if (node.kind === 'module') return [];
    const children = filterModuleTree(node.children, query, label);
    return children.length ? [{ ...node, children }] : [];
  });
}
