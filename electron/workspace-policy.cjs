'use strict';
const policy = require('./workspace-policy.json');

const managers = new Set(['owner', 'admin']);
const cadRoles = new Set(['owner', 'admin', 'technician']);
const appointmentRoles = new Set(['owner', 'admin', 'dentist', 'assistant']);

function routeRoot(value) {
  if (typeof value !== 'string' || !/^\/[a-z][a-z0-9-]*(?:[/?#]|$)/.test(value)) return '';
  const root = '/' + value.slice(1).split(/[/?#]/, 1)[0];
  return root === '/cad' ? '/design' : root;
}

function canAccessWorkspaceRoute(workspace, route) {
  if (!workspace || !Object.hasOwn(policy, workspace.type)) return false;
  const {type, role} = workspace;
  const root = routeRoot(route);
  if ((root === '/design' || root === '/cad-library') && !cadRoles.has(role)) return false;
  const {routes, management} = policy[type];
  return routes.includes(root) || (managers.has(role) && management.includes(root));
}

function canProposeWorkspaceAction(workspace, action) {
  if (action === 'new-appointment-draft') return workspace?.type === 'clinic' && appointmentRoles.has(workspace.role);
  return typeof action === 'string' && /^[a-z][a-z0-9-]*$/.test(action) && canAccessWorkspaceRoute(workspace, '/' + action);
}

module.exports = {canAccessWorkspaceRoute, canProposeWorkspaceAction, routeRoot};
