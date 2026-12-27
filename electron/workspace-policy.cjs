'use strict';
const policy = require('./workspace-policy.json');

const managers = new Set(['owner', 'admin']);
const cadRoles = new Set(['owner', 'admin', 'technician']);
const clinicWriters = new Set(['owner', 'admin', 'dentist', 'assistant']);

// Mirror the role gates in rc64_workspaces / rc64_scan_scope. Patient and
// case ownership still have to pass row-level security at write time.
function canManageClinicRecords(workspace) {
  return workspace?.type === 'clinic' && clinicWriters.has(workspace.role);
}

function canSaveWorkspaceScan(workspace) {
  return canManageClinicRecords(workspace) || (workspace?.type === 'laboratory' && cadRoles.has(workspace.role));
}

function routeRoot(value) {
  if (typeof value !== 'string' || !/^\/[a-z][a-z0-9-]*(?:[/?#]|$)/.test(value)) return '';
  const root = '/' + value.slice(1).split(/[/?#]/, 1)[0];
  return root === '/cad' ? '/design' : root;
}

function canAccessWorkspaceRoute(workspace, route) {
  if (!workspace || !Object.hasOwn(policy, workspace.type)) return false;
  const {type, role} = workspace;
  const root = routeRoot(route);
  if (root === '/appointments' && !canManageClinicRecords(workspace)) return false;
  if ((root === '/design' || root === '/cad-library') && !cadRoles.has(role)) return false;
  const {routes, management} = policy[type];
  return routes.includes(root) || (managers.has(role) && management.includes(root));
}

function canProposeWorkspaceAction(workspace, action) {
  if (action === 'new-appointment-draft') return canManageClinicRecords(workspace);
  return typeof action === 'string' && /^[a-z][a-z0-9-]*$/.test(action) && canAccessWorkspaceRoute(workspace, '/' + action);
}

module.exports = {canAccessWorkspaceRoute, canManageClinicRecords, canSaveWorkspaceScan, canProposeWorkspaceAction, routeRoot};
