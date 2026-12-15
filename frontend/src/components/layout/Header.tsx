'use client';

import React from 'react';
import { Avatar, Tag, Tooltip } from 'antd';
import { LogOut, Moon, Sun, Undo2 } from 'lucide-react';

/** Account block pinned to the bottom of the sidebar (guide, theme, profile, sign out). */
export default function SidebarFooter({
  collapsed,
  username,
  impersonation,
  isReadonly,
  isDarkTheme,
  onToggleTheme,
  onOpenProfile,
  onClearImpersonation,
  onLogout,
}: {
  collapsed: boolean;
  username: string | null;
  impersonation: { userId: number; username: string; permissions: string[] } | null;
  isReadonly: boolean;
  isDarkTheme: boolean;
  onToggleTheme: () => void;
  onOpenProfile: () => void;
  onClearImpersonation: () => void;
  onLogout: () => void;
}) {
  const tip = collapsed ? 'right' : 'top';
  const iconBtn = (label: string, icon: React.ReactNode, onClick: () => void, extra = '') => (
    <Tooltip title={label} placement={tip}>
      <button type="button" className={`sb-icon-btn${extra}`} onClick={onClick} aria-label={label}>
        {icon}
      </button>
    </Tooltip>
  );
  const name = username || 'User';
  return (
    <div className={`sb-footer${collapsed ? ' is-collapsed' : ''}`}>
      {(isReadonly || impersonation) && !collapsed ? (
        <div className="sb-footer-tags">
          {isReadonly ? <Tag color="blue">Readonly</Tag> : null}
          {impersonation ? <Tag color="orange">Preview · {impersonation.username}</Tag> : null}
        </div>
      ) : null}
      <div className="sb-footer-row">
        <Tooltip title={collapsed ? name : undefined} placement="right">
          <button type="button" className="sb-user" onClick={onOpenProfile} aria-label="Open profile">
            <Avatar size={26} style={{ background: 'var(--avatar-bg)', color: 'var(--text-contrast)', fontWeight: 700, fontSize: 13 }}>
              {name[0].toUpperCase()}
            </Avatar>
            {!collapsed ? <span className="sb-user-name">{name}</span> : null}
          </button>
        </Tooltip>
        {impersonation ? iconBtn('Exit permission preview', <Undo2 size={16} strokeWidth={1.9} />, onClearImpersonation) : null}
        {iconBtn(
          isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode',
          isDarkTheme ? <Sun size={16} strokeWidth={1.9} /> : <Moon size={16} strokeWidth={1.9} />,
          onToggleTheme,
        )}
        {iconBtn('Sign out', <LogOut size={16} strokeWidth={1.9} />, onLogout, ' is-danger')}
      </div>
    </div>
  );
}
