import React, { useEffect, useRef, useState } from 'react'
import { Avatar, Button, Skeleton, Tag, message, notification } from 'antd'
import { CheckCircleFilled, CheckOutlined, MinusCircleOutlined } from '@ant-design/icons'
import { changePassword, getRbacMe, getUser, updateUser } from 'services/accounts'
import { useGuide } from 'components/layout/useGuide'
import type { GuideStep } from 'components/layout/useGuide'
import FloatingInput from 'components/ui/FloatingInput'

const GUIDE_STEPS: GuideStep[] = [
  {
    selector: '[data-tour="pf-account"]',
    title: '1. Your account',
    description: 'Your username and role. The username is fixed and cannot be changed here.',
    placement: 'right',
  },
  {
    selector: '[data-tour="pf-details"]',
    title: '2. Edit your profile',
    description: 'Update your email, first name and last name. The Save button turns on as soon as something changes.',
    placement: 'top',
  },
  {
    selector: '[data-tour="pf-save"]',
    title: '3. Save your profile',
    description: 'Click Save to store profile changes. If the fields are greyed out, your role does not allow editing profiles.',
    placement: 'top',
  },
  {
    selector: '[data-tour="pf-password"]',
    title: '4. Change your password',
    description: 'Enter your current password, then the new one twice. The checklist turns green as the password meets each rule.',
    placement: 'top',
  },
]

type PasswordFieldErrors = { old_password?: string[]; new_password?: string[]; confirm_password?: string[] }

const asMessages = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.filter((m): m is string => typeof m === 'string')
  return []
}

const Profile: React.FC = () => {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [canEdit, setCanEdit] = useState<boolean>(false)
  const [role, setRole] = useState<'Superuser' | 'Read-only' | 'Member'>('Member')
  const [username, setUsername] = useState<string>('')
  const [email, setEmail] = useState<string>('')
  const [firstName, setFirstName] = useState<string>('')
  const [lastName, setLastName] = useState<string>('')
  // Last values stored on the server, used to tell whether the form has unsaved changes.
  const [initial, setInitial] = useState({ email: '', first: '', last: '' })
  const [oldPassword, setOldPassword] = useState<string>('')
  const [newPassword, setNewPassword] = useState<string>('')
  const [confirmPassword, setConfirmPassword] = useState<string>('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordErrors, setPasswordErrors] = useState<PasswordFieldErrors>({})
  const flashTimer = useRef<number | undefined>(undefined)
  const guide = useGuide(GUIDE_STEPS)

  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      try {
        const me = await getRbacMe()
        const id = String(me?.public_id || '')
        if (!id) throw new Error('Invalid current user')
        const perms = Array.isArray(me?.permissions) ? me.permissions : []
        const allowEdit = !!me?.is_superuser || perms.includes('auth.change_user') || perms.includes('accounts.change_user') || perms.includes('users.change_userprofile') || perms.some((p: string) => p.endsWith('.change_user') || p.endsWith('.change_userprofile'))
        setCanEdit(allowEdit)
        let readonly = false
        try { readonly = localStorage.getItem('siem_is_readonly') === '1' } catch { /* storage unavailable */ }
        setRole(me?.is_superuser ? 'Superuser' : readonly ? 'Read-only' : 'Member')
        setUserId(id)
        const u = await getUser(id)
        setUsername(u?.username || '')
        setEmail(u?.email || '')
        setFirstName(u?.first_name || '')
        setLastName(u?.last_name || '')
        setInitial({ email: u?.email || '', first: u?.first_name || '', last: u?.last_name || '' })
      } catch (e: any) {
        message.error(e?.message || 'Failed to load profile')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const emailValue = email.trim()
  const emailInvalid = emailValue.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)
  const dirty = emailValue !== initial.email.trim() || firstName.trim() !== initial.first.trim() || lastName.trim() !== initial.last.trim()

  const newPasswordValue = newPassword.trim()
  const confirmPasswordValue = confirmPassword.trim()
  const lowerNew = newPasswordValue.toLowerCase()
  const lowerUser = username.trim().toLowerCase()
  // Live checklist mirroring the server's rules (the server stays the source of truth).
  const passwordRules = [
    { label: '8+ characters', ok: newPasswordValue.length >= 8 },
    { label: 'Not only numbers', ok: newPasswordValue.length > 0 && !/^\d+$/.test(newPasswordValue) },
    { label: 'Different from username', ok: newPasswordValue.length > 0 && !(lowerUser && (lowerNew.includes(lowerUser) || lowerUser.includes(lowerNew))) },
    { label: 'Matches confirmation', ok: newPasswordValue.length > 0 && newPasswordValue === confirmPasswordValue },
  ]
  const rulesPassed = passwordRules.filter((r) => r.ok).length
  const allRulesOk = rulesPassed === passwordRules.length
  // Strength: the three content rules plus a bonus for length; 0..4.
  const strength = newPasswordValue.length === 0 ? 0 : passwordRules.slice(0, 3).filter((r) => r.ok).length + (newPasswordValue.length >= 12 ? 1 : 0)
  const strengthLabel = ['', 'Weak', 'Fair', 'Good', 'Strong'][Math.min(strength, 4)]
  const passwordMismatch = newPasswordValue.length > 0 && confirmPasswordValue.length > 0 && newPasswordValue !== confirmPasswordValue

  const handleSave = async () => {
    if (!userId) return
    if (!canEdit) {
      message.error('No permission to update profile')
      return
    }
    if (emailInvalid) return
    setSaving(true)
    try {
      await updateUser(userId, {
        email: emailValue || undefined,
        first_name: firstName.trim() || undefined,
        last_name: lastName.trim() || undefined,
      })
      setInitial({ email: emailValue, first: firstName.trim(), last: lastName.trim() })
      setSavedFlash(true)
      window.clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setSavedFlash(false), 2200)
    } catch (e: any) {
      message.error(e?.response?.data?.detail || e?.message || 'Failed to update profile')
    } finally {
      setSaving(false)
    }
  }

  const handleChangePassword = async () => {
    if (!oldPassword.trim()) {
      setPasswordErrors({ old_password: ['Enter your current password'] })
      return
    }
    if (!allRulesOk) return
    setPasswordErrors({})
    setPasswordSaving(true)
    try {
      await changePassword({
        old_password: oldPassword,
        new_password: newPasswordValue,
        confirm_password: confirmPasswordValue,
      })
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      message.success('Password updated')
    } catch (e: any) {
      const data = e?.response?.data
      const fieldErrors: PasswordFieldErrors = {
        old_password: asMessages(data?.old_password),
        new_password: asMessages(data?.new_password),
        confirm_password: asMessages(data?.confirm_password),
      }
      const hasFieldError = Object.values(fieldErrors).some((list) => list && list.length)
      if (hasFieldError) {
        setPasswordErrors(fieldErrors)
      } else {
        // Not tied to a field (throttling, permission, network): show it as a notification.
        const general = [...asMessages(data?.detail), ...asMessages(data?.message), ...asMessages(data?.non_field_errors)]
        notification.error({
          message: 'Password not updated',
          description: general[0] || e?.message || 'Failed to update password',
          placement: 'topRight',
          duration: 8,
        })
      }
    } finally {
      setPasswordSaving(false)
    }
  }

  const fieldError = (list?: string[]) => (list && list.length
    ? (list.length === 1 ? list[0] : <ul>{list.map((m) => <li key={m}>{m}</li>)}</ul>)
    : undefined)
  const clearError = (key: keyof PasswordFieldErrors) => setPasswordErrors((prev) => (prev[key]?.length ? { ...prev, [key]: [] } : prev))

  const initial_ = (username || 'U').charAt(0).toUpperCase()

  return (
    <div className="profile-shell">
      <aside className="profile-card profile-account" data-tour="pf-account" style={{ ['--i' as any]: 0 }}>
        {loading ? <Skeleton active avatar={{ size: 72 }} paragraph={{ rows: 2 }} title={false} /> : (
          <>
            <Avatar size={72} className="profile-avatar">{initial_}</Avatar>
            <div className="profile-account-name">{username || '-'}</div>
            <div className="profile-account-email">{initial.email || 'No email set'}</div>
            <Tag className={`profile-role profile-role-${role.toLowerCase()}`} bordered={false}>{role}</Tag>
            <div className="profile-account-note">Your username is fixed. Contact an administrator if it needs to change.</div>
          </>
        )}
      </aside>

      <div className="profile-main">
        <section className="profile-card" data-tour="pf-details" style={{ ['--i' as any]: 1 }}>
          <header className="profile-card-head">
            <h2>Profile</h2>
            <p>How you appear to your team.</p>
          </header>
          {loading ? <Skeleton active paragraph={{ rows: 4 }} title={false} /> : (
            <>
              <div className="profile-grid">
                <div className="profile-span-2">
                  <FloatingInput
                    label="Email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    disabled={!canEdit}
                    onChange={(e) => setEmail(e.target.value)}
                    error={emailInvalid ? 'Enter a valid email address' : undefined}
                  />
                </div>
                <FloatingInput label="First name" autoComplete="given-name" value={firstName} disabled={!canEdit} onChange={(e) => setFirstName(e.target.value)} />
                <FloatingInput label="Last name" autoComplete="family-name" value={lastName} disabled={!canEdit} onChange={(e) => setLastName(e.target.value)} />
              </div>
              <footer className="profile-card-foot">
                <span className={`profile-dirty${dirty && canEdit ? ' is-visible' : ''}`}>Unsaved changes</span>
                <Button
                  type="primary"
                  className={`profile-save${savedFlash ? ' is-saved' : ''}`}
                  onClick={handleSave}
                  loading={saving}
                  disabled={!canEdit || !dirty || emailInvalid}
                  data-tour="pf-save"
                  icon={savedFlash ? <CheckOutlined /> : undefined}
                >
                  {savedFlash ? 'Saved' : 'Save changes'}
                </Button>
              </footer>
            </>
          )}
        </section>

        <form
          className="profile-card"
          data-tour="pf-password"
          style={{ ['--i' as any]: 2 }}
          onSubmit={(e) => { e.preventDefault(); void handleChangePassword() }}
        >
          <header className="profile-card-head">
            <h2>Security</h2>
            <p>Change your password. You stay signed in on this device; other sessions are signed out.</p>
          </header>
          {loading ? <Skeleton active paragraph={{ rows: 3 }} title={false} /> : (
            <>
              <div className="profile-grid">
                <div className="profile-span-2">
                  <FloatingInput
                    password
                    label="Current password"
                    autoComplete="current-password"
                    value={oldPassword}
                    onChange={(e) => { setOldPassword(e.target.value); clearError('old_password') }}
                    error={fieldError(passwordErrors.old_password)}
                  />
                </div>
                <FloatingInput
                  password
                  label="New password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => { setNewPassword(e.target.value); clearError('new_password') }}
                  error={fieldError(passwordErrors.new_password)}
                />
                <FloatingInput
                  password
                  label="Confirm new password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => { setConfirmPassword(e.target.value); clearError('confirm_password') }}
                  error={fieldError(passwordErrors.confirm_password) || (passwordMismatch ? 'Passwords do not match' : undefined)}
                />
              </div>

              <div className={`password-meter${newPasswordValue ? ' is-visible' : ''}`} aria-live="polite">
                <div className="password-meter-track">
                  <div className={`password-meter-bar level-${strength}`} style={{ width: `${(strength / 4) * 100}%` }} />
                </div>
                <span className={`password-meter-label level-${strength}`}>{strengthLabel}</span>
              </div>
              <ul className="password-chips" aria-label="Password requirements">
                {passwordRules.map((rule) => (
                  <li key={rule.label} className={rule.ok ? 'is-ok' : ''}>
                    {rule.ok ? <CheckCircleFilled /> : <MinusCircleOutlined />}
                    <span>{rule.label}</span>
                  </li>
                ))}
              </ul>

              <footer className="profile-card-foot">
                <span className="profile-foot-hint">{newPasswordValue ? `${rulesPassed} of ${passwordRules.length} requirements met` : ''}</span>
                <Button type="primary" htmlType="submit" loading={passwordSaving} disabled={!oldPassword.trim() || !allRulesOk}>
                  Update password
                </Button>
              </footer>
            </>
          )}
        </form>
      </div>
      {guide}
    </div>
  )
}

export default Profile
