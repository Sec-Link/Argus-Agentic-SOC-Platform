'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Layout, Card, ConfigProvider, message, theme as antdTheme } from 'antd';
import { usePathname, useRouter } from 'next/navigation';
import { getEnabledModules, getRbacMe, isCurrentBrowserSession, logout } from 'services/accounts';
import { isRouteModuleEnabled } from '../../modules/accounts/moduleState';
import { permissionByKey, resolveRouteKey, type RouteKey } from '../../route';
import Sidebar from './Sidebar';
import GuideButton from './GuideButton';
import PageHeader, { hasPageHeader } from './PageHeader';
import AssistantWorkspace from '../../modules/aiAssistant/AssistantWorkspace';
import { AssistantPageContextProvider } from '../../modules/aiAssistant/AssistantPageContext';

const { Content } = Layout;

export default function BasicLayout({
  children,
  onLoggedOut,
}: {
  children: React.ReactNode;
  onLoggedOut?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname() || '/dashboard';

  const [username, setUsername] = useState<string | null>(null);
  const [rbacMe, setRbacMe] = useState<any | null>(null);
  // Modules loaded by the backend; null until known (see modules/accounts/moduleState.ts).
  const [enabledModules, setEnabledModules] = useState<string[] | null>(null);

  const [siderWidth, setSiderWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 260;
    try {
      const raw = localStorage.getItem('siem_sider_width');
      const val = raw ? Number(raw) : NaN;
      if (!Number.isFinite(val)) return 260;
      return Math.min(340, Math.max(220, val));
    } catch {
      return 260;
    }
  });
  const [siderCollapsed, setSiderCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('siem_sider_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [siderWidthCustomized, setSiderWidthCustomized] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('siem_sider_width') != null;
    } catch {
      return false;
    }
  });
  const [isResizing, setIsResizing] = useState(false);
  const [openKeys, setOpenKeys] = useState<string[]>(['monitorGroup']);
  const [uiTheme, setUiTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      return localStorage.getItem('siem_ui_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [impersonation, setImpersonation] = useState<{
    userId: number;
    username: string;
    permissions: string[];
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('siem_impersonation');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const { key: selectedKey } = resolveRouteKey(pathname);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const u = localStorage.getItem('siem_username');
      if (u) setUsername(u);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const syncImpersonation = () => {
      try {
        const raw = localStorage.getItem('siem_impersonation');
        setImpersonation(raw ? JSON.parse(raw) : null);
      } catch {
        setImpersonation(null);
      }
    };
    syncImpersonation();
    window.addEventListener('storage', syncImpersonation);
    window.addEventListener('siem_impersonation_changed', syncImpersonation as EventListener);
    return () => {
      window.removeEventListener('storage', syncImpersonation);
      window.removeEventListener('siem_impersonation_changed', syncImpersonation as EventListener);
    };
  }, []);

  useEffect(() => {
    const loadMe = async () => {
      try {
        const res = await getRbacMe();
        setRbacMe(res);
      } catch {
        setRbacMe(null);
      }
    };
    loadMe();
  }, []);

  useEffect(() => {
    getEnabledModules()
      .then((res) => setEnabledModules(Array.isArray(res?.enabled_modules) ? res.enabled_modules : null))
      .catch(() => setEnabledModules(null));
  }, []);

  const effectivePermissions: string[] = impersonation
    ? (Array.isArray(impersonation.permissions) ? impersonation.permissions : [])
    : (Array.isArray(rbacMe?.permissions) ? rbacMe.permissions : []);

  useEffect(() => {
    try {
      localStorage.setItem('siem_sider_width', String(siderWidth));
    } catch {}
  }, [siderWidth]);

  useEffect(() => {
    try {
      localStorage.setItem('siem_sider_collapsed', siderCollapsed ? '1' : '0');
    } catch {}
  }, [siderCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem('siem_ui_theme', uiTheme);
    } catch {}
  }, [uiTheme]);

  useEffect(() => {
    if (!isResizing) return;
    const onMove = (e: MouseEvent) => {
      const next = Math.min(340, Math.max(220, e.clientX));
      setSiderWidth(next);
    };
    const onUp = () => setIsResizing(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizing]);

  // keep sensible parent open when a child is selected
  useEffect(() => {
    if (['dashboard', 'alerts', 'reports'].includes(selectedKey)) setOpenKeys(['monitorGroup']);
    else if (['tickets', 'assets'].includes(selectedKey)) setOpenKeys(['investigationGroup']);
    else if (['detection','integrations', 'orchestrator', 'correlation'].includes(selectedKey)) setOpenKeys(['dataPipelineGroup']);
    else if (['interfaces', 'workflows', 'workflow-executions'].includes(selectedKey)) {
      setOpenKeys(['automationGroup']);
    } else if (['permissions', 'ai-assistant', 'registration-approvals', 'audit-logs', 'system-settings', 'module-management'].includes(selectedKey)) {
      setOpenKeys(['administrationGroup']);
    } else {
      setOpenKeys(['monitorGroup']);
    }
  }, [selectedKey]);

  const canAccess = (perm?: string, key?: RouteKey) => {
    // Hide routes whose backend module is not loaded.
    if (key && !isRouteModuleEnabled(key, enabledModules)) return false;
    if (key === 'permissions') {
      return !impersonation && Boolean(rbacMe?.is_staff || rbacMe?.is_superuser);
    }
    if (key === 'ai-assistant') {
      if (impersonation || rbacMe?.is_readonly !== false) return false;
      if (rbacMe?.is_superuser) return true;
      return [
        'ai_assistant.view_modelprofile',
        'ai_assistant.view_executionsettings',
        'ai_assistant.view_agentconfig',
        'ai_assistant.view_httptoolconfig',
        'ai_assistant.view_externalmcpserver',
        'ai_assistant.view_builtinmcptoolaccess',
        'ai_assistant.view_skillconfig',
        'ai_assistant.review_all_modelusage',
      ].some((permission) => effectivePermissions.includes(permission));
    }
    if (key === 'system-settings' || key === 'module-management') {
      return !impersonation && Boolean(rbacMe?.is_staff);
    }
    if (!perm) return true;
    if (!rbacMe && !impersonation) return true;
    if (!impersonation && rbacMe?.is_superuser) return true;
    return effectivePermissions.includes(perm);
  };

  const settingsItems = useMemo(
    () =>
      [
        { key: 'integrations' as RouteKey, label: 'Integrations' },
        { key: 'orchestrator' as RouteKey, label: 'Orchestrator' },
        { key: 'correlation' as RouteKey, label: 'Correlation' },
        { key: 'detection' as RouteKey, label: 'Detection' },
        { key: 'workflows' as RouteKey, label: 'Workflows' },
        // Shortened label for space efficiency in sidebar.
        { key: 'workflow-executions' as RouteKey, label: 'Executions' },
        { key: 'permissions' as RouteKey, label: 'Access Management' },
        { key: 'registration-approvals' as RouteKey, label: 'Approvals' },
        { key: 'audit-logs' as RouteKey, label: 'Audit Logs' },
        { key: 'system-settings' as RouteKey, label: 'System Settings' },
        { key: 'module-management' as RouteKey, label: 'Module Management' },
        { key: 'ai-assistant' as RouteKey, label: 'AI Assistant' },
      ].filter((item) => canAccess(permissionByKey[item.key], item.key)),
    [effectivePermissions, impersonation, rbacMe, enabledModules]
  );

  const autoSiderWidth = useMemo(() => {
    const baseLabels = [
      'Dashboard',
      'Alerts',
      'Tickets',
      'Settings',
      'Monitoring',
      'Investigation',
      'Data Pipeline',
      'Detection',
      'Automation',
      'Administration',
      'Access Management',
      'Correlation',
      'Orchestrator',
      'Interfaces',
      'Executions',
      'Integrations',
    ];
    const dynamicLabels = settingsItems.map((i) => i.label);
    const labels = [...baseLabels, ...dynamicLabels];
    const longest = labels.reduce((max, label) => Math.max(max, label.length), 0);
    return Math.min(340, Math.max(240, longest * 8 + 96));
  }, [settingsItems]);

  useEffect(() => {
    if (!siderWidthCustomized) setSiderWidth(autoSiderWidth);
  }, [autoSiderWidth, siderWidthCustomized]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      if (isCurrentBrowserSession()) message.error('Could not confirm sign-out. Please try again.');
      return;
    }
    onLoggedOut?.();
    window.location.replace('/');
  };

  const handleToggleTheme = () => {
    setUiTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('siem_ui_theme', next);
      } catch {}
      window.dispatchEvent(new CustomEvent('siem_theme_changed', { detail: { theme: next } }));
      return next;
    });
  };

  const clearImpersonation = () => {
    try {
      localStorage.removeItem('siem_impersonation');
    } catch {}
    setImpersonation(null);
    window.dispatchEvent(new Event('siem_impersonation_changed'));
  };

  const renderDenied = () => (
    <Card title="Access denied">
      <div>{impersonation && (selectedKey === 'permissions' || selectedKey === 'ai-assistant')
        ? 'Exit the permission preview to open administration settings with your own account.'
        : 'This view does not have permission to access this feature.'}</div>
    </Card>
  );

  const renderModuleDisabled = () => (
    <Card title="Module disabled">
      <div>This feature belongs to a module that is not enabled on this deployment.</div>
    </Card>
  );

  const currentPerm = permissionByKey[selectedKey];
  const moduleEnabled = isRouteModuleEnabled(selectedKey, enabledModules);
  const accessAllowed = moduleEnabled && canAccess(currentPerm, selectedKey);
  const content = !moduleEnabled
    ? renderModuleDisabled()
    : accessAllowed
      ? children
      : renderDenied();
  const antdThemeConfig = useMemo(
    () =>
      uiTheme === 'dark'
        ? {
            algorithm: antdTheme.darkAlgorithm,
            token: {
              colorPrimary: '#3d7cff',
              colorBgBase: '#000000',
              colorBgLayout: '#000000',
              colorBgContainer: '#0b1426',
              colorText: '#dbe6ff',
              colorTextSecondary: '#a9b6d3',
              colorBorder: '#2a3f67',
            },
            components: {
              Layout: { bodyBg: '#000000', headerBg: '#060b18', siderBg: '#060b18' },
              Card: { colorBgContainer: '#0b1426' },
              Modal: { contentBg: '#0b1426', headerBg: '#0b1426' },
              Table: { colorBgContainer: '#0b1426', headerBg: '#101c33' },
              Input: { colorBgContainer: '#0f1b31', activeBorderColor: '#4b89ff' },
              Select: { colorBgContainer: '#0f1b31', optionSelectedBg: '#1a2d4d' },
              Menu: { itemSelectedBg: 'rgba(173, 198, 255, 0.22)', itemHoverBg: 'rgba(173, 198, 255, 0.14)' },
            },
          }
        : {
            algorithm: antdTheme.defaultAlgorithm,
            token: {
              colorPrimary: '#1f6fd1',
              colorBgLayout: '#f5faff',
            },
          },
    [uiTheme]
  );

  return (
    <ConfigProvider theme={antdThemeConfig}>
      <AssistantPageContextProvider key={impersonation?.userId ?? 'current-user'} pathname={pathname} permissionPreview={!!impersonation}>
      <Layout
        className={uiTheme === 'dark' ? 'theme-dark' : 'theme-light'}
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'flex-start',
          background: 'var(--bg-main)',
          transition: 'background-color 180ms ease',
        }}
      >
        <style>{`
        .siem-menu-pale .ant-menu-item, .siem-menu-pale .ant-menu-submenu-title {
          color: var(--text-primary);
          border-radius: 10px;
          margin-inline: 8px;
          width: calc(100% - 16px);
          transition: background-color 190ms ease, transform 190ms ease, box-shadow 190ms ease;
        }
        .siem-menu-pale .ant-menu-item .anticon, .siem-menu-pale .ant-menu-submenu-title .anticon { color: var(--text-primary); }
        .siem-menu-pale .ant-menu-title-content {
          white-space: nowrap;
          font-family: "IBM Plex Sans", "JetBrains Mono", "Segoe UI", sans-serif;
          letter-spacing: 0.22px;
          font-size: 13.6px;
          line-height: 1.3;
          text-rendering: geometricPrecision;
        }
        .siem-menu-pale .ant-menu-sub.ant-menu-inline { background: transparent !important; }
        .siem-menu-pale .ant-menu-item:hover, .siem-menu-pale .ant-menu-item-active, .siem-menu-pale .ant-menu-item-selected, .siem-menu-pale .ant-menu-submenu-title:hover {
          background: var(--menu-hover-bg) !important;
          color: var(--text-primary) !important;
          transform: translateX(2px);
        }
        .siem-menu-pale .ant-menu-item-selected {
          background: var(--menu-selected-bg) !important;
          box-shadow: inset 2px 0 0 var(--menu-selected-edge);
        }
        /* Collapsed rail: roomier vertical rhythm (AntD handles icon centering) */
        .siem-menu-pale.ant-menu-inline-collapsed { padding-top: 6px; }
        .siem-menu-pale.ant-menu-inline-collapsed .ant-menu-submenu-title,
        .siem-menu-pale.ant-menu-inline-collapsed .ant-menu-item {
          height: 48px !important;
          line-height: 48px !important;
          margin-block: 8px !important;
        }
        /* Collapsed flyout popover: elegant, legible category header */
        .ant-menu-submenu-popup .ant-menu-item-group-title {
          font-size: 13px;
          font-weight: 600;
          letter-spacing: 0.4px;
          color: inherit;
          opacity: 0.85;
          padding: 10px 16px 8px;
          margin-bottom: 2px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.16);
        }
        /* The collapsed logo becomes the expand affordance on hover. */
        .sidebar-brand-row {
          position: relative;
          border-bottom: 1px solid rgba(148, 163, 184, 0.16);
        }
        .sidebar-brand-action {
          position: relative;
          min-width: 0;
          border-radius: 10px;
          outline: none;
        }
        .sidebar-brand-action:focus-visible {
          box-shadow: 0 0 0 2px var(--menu-selected-edge);
        }
        .sidebar-brand-action.is-collapsed {
          width: 44px;
          height: 44px;
          justify-content: center;
        }
        .sidebar-brand-expand-icon {
          position: absolute;
          color: var(--text-primary);
          opacity: 0;
          transform: scale(.82);
          transition: opacity 150ms ease, transform 180ms cubic-bezier(.22,1,.36,1);
        }
        .sidebar-brand-action.is-collapsed .sidebar-brand-logo {
          transition: opacity 150ms ease, transform 180ms cubic-bezier(.22,1,.36,1);
        }
        .sidebar-brand-action.is-collapsed:hover .sidebar-brand-logo,
        .sidebar-brand-action.is-collapsed:focus-visible .sidebar-brand-logo {
          opacity: 0;
          transform: scale(.82);
        }
        .sidebar-brand-action.is-collapsed:hover .sidebar-brand-expand-icon,
        .sidebar-brand-action.is-collapsed:focus-visible .sidebar-brand-expand-icon {
          opacity: .9;
          transform: scale(1);
        }
        .sidebar-toggle-btn.ant-btn {
          color: var(--text-primary);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          opacity: 0.8;
          transition: opacity 160ms ease, background-color 160ms ease;
        }
        .sidebar-toggle-btn.ant-btn:hover {
          opacity: 1;
          background: var(--menu-hover-bg) !important;
        }
        .sidebar-collapse-btn.ant-btn {
          position: absolute;
          right: 2px;
          width: 28px;
          min-width: 28px;
          opacity: .32;
        }
        .sidebar-brand-row:hover .sidebar-collapse-btn.ant-btn,
        .sidebar-collapse-btn.ant-btn:focus-visible {
          opacity: .78;
        }
        `}</style>
        <Sidebar
          siderWidth={siderWidth}
          siderCollapsed={siderCollapsed}
          openKeys={openKeys}
          selectedKey={selectedKey}
          settingsItems={settingsItems}
          setSiderCollapsed={setSiderCollapsed}
          setOpenKeys={setOpenKeys}
          setIsResizing={setIsResizing}
          setSiderWidthCustomized={setSiderWidthCustomized}
          canAccess={canAccess}
          onNavigate={(path) => router.push(path)}
          account={{
            username,
            impersonation,
            isReadonly: !!rbacMe?.is_readonly,
            isDarkTheme: uiTheme === 'dark',
            onToggleTheme: handleToggleTheme,
            onOpenProfile: () => router.push('/profile'),
            onClearImpersonation: clearImpersonation,
            onLogout: handleLogout,
          }}
        />

        <AssistantWorkspace pathname={pathname} readonly={rbacMe?.is_readonly !== false}>
        <Layout style={{ flex: 1, minWidth: 0, background: 'var(--bg-main)', transition: 'background-color 180ms ease' }}>
          <Content style={{ minWidth: 0, padding: '20px 24px 24px', overflowX: 'hidden', background: 'var(--bg-main)', color: 'var(--text-primary)' }}>
            <div id="argus-page-content" key={pathname} className="siem-page-transition argus-page" style={{ minWidth: 0, maxWidth: '100%' }}>
              {accessAllowed && hasPageHeader(selectedKey, pathname) ? (
                <>
                  <div className="argus-guide-slot"><GuideButton /></div>
                  <PageHeader routeKey={selectedKey} />
                </>
              ) : (
                <div className="argus-guide-row"><GuideButton /></div>
              )}
              {content}
            </div>
          </Content>
        </Layout>
        </AssistantWorkspace>
      </Layout>
      </AssistantPageContextProvider>
    </ConfigProvider>
  );
}
