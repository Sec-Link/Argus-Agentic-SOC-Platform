import React, { useEffect, useState } from 'react';
import { Card, Space, Typography } from 'antd';
import LoginWave from './LoginWave';
import LoginSwitcher, { LoginMode } from './LoginSwitcher';
import InternalLoginForm from './InternalLoginForm';
import ExternalOtpForm from './ExternalOtpForm';

interface Props {
  onLogin: () => void;
}

const STORAGE_KEY = 'siem_login_mode';

const LoginForm: React.FC<Props> = ({ onLogin }) => {
  const [mode, setMode] = useState<LoginMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'internal' || saved === 'externalOtp') return saved;
    } catch {}
    return 'internal';
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {}
  }, [mode]);

  return (
    <div className="login-cyber-wrap">
      <div className="login-cyber-bg-grid" />
      <div className="login-cyber-glow login-cyber-glow-a" />
      <div className="login-cyber-glow login-cyber-glow-b" />
      <LoginWave />
      <Card className="login-cyber-card" role="region" aria-label="Authentication panel">
        <Space direction="vertical" style={{ width: '100%' }} size={16}>
          <div className="login-brand-wrap">
            <img src="/seclink-logo.png" alt="Argus logo" className="login-brand-logo" />
          </div>
          <Typography.Title level={3} style={{ textAlign: 'center', margin: 0, color: '#d8e8ff', lineHeight: 1.35 }}>
            <span className="argus-brand-wordmark argus-brand-wordmark-login argus-brand-wordmark-login-accent">Argus</span>{' '}
            <span className="login-title-text">Agentic SOC Platform</span>
          </Typography.Title>
          <LoginSwitcher mode={mode} onChange={setMode} />

          <div className="login-mode-panel-wrap" key={mode}>
            {mode === 'internal' ? (
              <InternalLoginForm onLoginSuccess={onLogin} />
            ) : (
              <ExternalOtpForm onLoginSuccess={onLogin} />
            )}
          </div>
        </Space>
      </Card>
    </div>
  );
};

export default LoginForm;
