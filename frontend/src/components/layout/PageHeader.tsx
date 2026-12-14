import React from 'react';
import type { RouteKey } from '../../route';

// One title + one-line description per page, rendered by BasicLayout above every page so that
// switching between pages never changes the type size or the position of the heading.
const PAGE_META: Record<RouteKey, { title: string; description: string }> = {
  dashboard: { title: 'Overview', description: 'Security posture, detection coverage and key metrics at a glance.' },
  alerts: { title: 'Alerts', description: 'Alerts raised by your detection rules. Filter, sort and open an alert for its full context.' },
  reports: { title: 'Reports', description: 'Compose a reusable Markdown report with live SOC metrics and your organization branding.' },
  tickets: { title: 'Tickets', description: 'Investigate, assign and resolve security incidents.' },
  assets: { title: 'Assets', description: 'Hosts and other assets that alerts and incidents refer to.' },
  integrations: { title: 'Integrations', description: 'Manage and configure your SIEM data ingestion pipelines and connectors.' },
  orchestrator: { title: 'Orchestrator', description: 'Schedule tasks that copy data from Elasticsearch into the platform database.' },
  correlation: { title: 'Correlation', description: 'Configure correlation ordering rules and review correlated activity.' },
  detection: { title: 'Detection', description: 'Write detection rules in Sigma and publish them to Kibana, Splunk or ClickStack.' },
  interfaces: { title: 'Interfaces', description: 'Manage the interface endpoints that external systems send requests to.' },
  workflows: { title: 'Workflows', description: 'Build, run and monitor automated response workflows.' },
  'workflow-executions': { title: 'Executions', description: 'History and results of workflow runs.' },
  permissions: { title: 'Access Management', description: 'Manage users, groups and permissions.' },
  'registration-approvals': { title: 'Approvals', description: 'Review and decide on registration requests.' },
  'audit-logs': { title: 'Audit Logs', description: 'Review sign-in, administration and activity events.' },
  'system-settings': { title: 'System Settings', description: 'Platform-wide settings, such as the API targets workflows may call.' },
  'module-management': { title: 'Module Management', description: 'Choose which optional modules the backend loads.' },
  'ai-assistant': { title: 'AI Assistant', description: 'Models, execution limits, agents, tools and MCP used by the assistant.' },
  profile: { title: 'My Profile', description: 'Your account details and password.' },
};

// Ticket detail carries its own heading (ticket number), so the generic one is skipped there.
// Rule detail keeps the page header so the top of the Detection pages is the same list or detail.
const DETAIL_ROUTES = [/^\/tickets\/.+/, /^\/list\/.+/];

export const hasPageHeader = (key: RouteKey, pathname: string) =>
  Boolean(PAGE_META[key]) && !DETAIL_ROUTES.some((re) => re.test(pathname));

const PageHeader: React.FC<{ routeKey: RouteKey }> = ({ routeKey }) => {
  const meta = PAGE_META[routeKey];
  if (!meta) return null;
  return (
    <header className="argus-page-header" data-tour="page-header">
      <h1>{meta.title}</h1>
      <p>{meta.description}</p>
    </header>
  );
};

export default PageHeader;
