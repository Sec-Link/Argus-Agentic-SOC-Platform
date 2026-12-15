import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Card, Col, Row, Select, Space, Tabs, Transfer, Button, message, Tag, Tooltip, Popconfirm, Badge, Input, Modal, List, Typography, Switch } from 'antd'
import { PlusCircleOutlined, DeleteOutlined, FilterOutlined } from '@ant-design/icons'
import FloatingInput from 'components/ui/FloatingInput'
import { createGroup, createUser, deleteGroup, deleteUser, getGroupPermissions, getRbacMe, getUser, getUserPermissions, listGroups, listPermissions, listUsers, resetUserPassword, updateGroup, updateGroupPermissions, updateUser, updateUserGroups, updateUserPermissions } from 'services/accounts'
import { useAccessSelection } from './useAccessSelection'

import { useGuide } from 'components/layout/useGuide'
import type { GuideStep } from 'components/layout/useGuide'

const GUIDE_STEPS: GuideStep[] = [
  {
    selector: '[data-tour="pm-tabs"]',
    title: '1. Users and Groups',
    description: 'Use the Users tab to manage individual accounts and the Groups tab to manage shared sets of permissions and members.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="pm-user-list"]',
    title: '2. Find a user',
    description: 'Search the list and click a username to select it. Superuser and Staff badges show elevated accounts.',
    placement: 'right',
  },
  {
    selector: '[data-tour="pm-user-create"]',
    title: '3. Create a user',
    description: 'Click Create user to add an account with a username, email, role flags and group membership.',
    placement: 'right',
  },
  {
    selector: '[data-tour="pm-user-detail"]',
    title: '4. Edit the selected user',
    description: 'Under Profile you can update details, Active / Staff / Superuser flags and groups, reset the password, preview the user\'s permissions or delete the user. Direct permissions and Effective permissions have their own tabs.',
    placement: 'left',
  },
  {
    selector: '[data-tour="pm-user-transfer"]',
    title: '5. Assign direct permissions',
    description: 'Pick a Category, then move permissions from Available to Assigned. Assign and Clear apply a whole category at once.',
    placement: 'top',
  },
  {
    selector: '[data-tour="pm-group-list"]',
    title: '6. Manage groups',
    description: 'Search groups, create a new one, and click a group to edit it. The number beside each name is its member count.',
    placement: 'right',
  },
  {
    selector: '[data-tour="pm-group-detail"]',
    title: '7. Edit the selected group',
    description: 'Rename or delete the group under Details, add or remove people under Members, and set what the group may do under Group permissions.',
    placement: 'left',
  },
  {
    selector: '[data-tour="pm-group-transfer"]',
    title: '8. Group permissions',
    description: 'Permissions given to a group apply to every member, in addition to each member\'s direct permissions.',
    placement: 'top',
  },
]

type BasicUser = {
  id: number
  public_id: string
  username: string
  email?: string
  first_name?: string
  last_name?: string
  is_active?: boolean
  is_staff?: boolean
  is_superuser?: boolean
  groups?: number[]
}
type BasicGroup = { id: number; name: string; permissions?: number[] }
type PermissionItem = { id: number; name: string; codename: string; app_label: string; model: string }

async function loadGroupAccess(id: number): Promise<PermissionItem[]> {
  const result = await getGroupPermissions(id)
  if (result?.group_id !== id || !Array.isArray(result.permissions)) throw new Error('Invalid group permissions')
  return result.permissions
}

async function loadUserAccess(id: string) {
  const [user, direct] = await Promise.all([getUser(id), getUserPermissions(id)])
  if (user?.public_id !== id || !Array.isArray(user.groups) || direct?.public_id !== id || !Array.isArray(direct.permissions)) {
    throw new Error('Invalid user permissions')
  }
  const inherited = (await Promise.all((user.groups as number[]).map(loadGroupAccess))).flat()
  return { user: user as BasicUser, direct: direct.permissions as PermissionItem[], inherited }
}

const Permissions: React.FC = () => {
  const [users, setUsers] = useState<BasicUser[]>([])
  const [groups, setGroups] = useState<BasicGroup[]>([])
  const [permissions, setPermissions] = useState<PermissionItem[]>([])
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>(undefined)
  const [selectedGroupId, setSelectedGroupId] = useState<number | undefined>(undefined)
  const [revision, setRevision] = useState(0)
  const [directoryRevision, setDirectoryRevision] = useState(0)
  const [directoryError, setDirectoryError] = useState(false)
  const [canWrite, setCanWrite] = useState(false)
  const [savingAction, setSavingAction] = useState<string | null>(null)
  const saving = savingAction !== null
  const writeLock = useRef(false)
  const userAccess = useAccessSelection(selectedUserId, revision, loadUserAccess)
  const groupAccess = useAccessSelection(selectedGroupId, revision, loadGroupAccess)
  const userPermissionIds = userAccess?.data?.direct.map((p) => p.id) || []
  const groupPermissionIds = groupAccess?.data?.map((p) => p.id) || []
  const [userPermissionFilter, setUserPermissionFilter] = useState<string>('all')
  const [groupPermissionFilter, setGroupPermissionFilter] = useState<string>('all')
  const [directoryReady, setDirectoryReady] = useState(false)
  const [activeTab, setActiveTab] = useState<string>('user')
  const [userTab, setUserTab] = useState('profile')
  const [groupTab, setGroupTab] = useState('details')
  const guide = useGuide(GUIDE_STEPS)
  const [groupSearch, setGroupSearch] = useState<string>('')
  const [createGroupOpen, setCreateGroupOpen] = useState(false)
  const [createGroupName, setCreateGroupName] = useState<string>('')
  const [groupNameDraft, setGroupNameDraft] = useState<string>('')
  const [userSearch, setUserSearch] = useState<string>('')
  const [userPage, setUserPage] = useState<number>(1)
  const [userPageSize, setUserPageSize] = useState<number>(10)
  const [createUserOpen, setCreateUserOpen] = useState(false)
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false)
  const [resetErrors, setResetErrors] = useState<{ new_password?: string[]; confirm_password?: string[]; general?: string }>({})
  const [resetPasswordDraft, setResetPasswordDraft] = useState({
    new_password: '',
    confirm_password: '',
  })
  const [createUserDraft, setCreateUserDraft] = useState({
    username: '',
    email: '',
    first_name: '',
    last_name: '',
    is_active: true,
    is_staff: false,
    is_superuser: false,
    groups: [] as number[],
  })
  const [userDraft, setUserDraft] = useState({
    id: undefined as string | undefined,
    username: '',
    email: '',
    first_name: '',
    last_name: '',
    is_active: true,
    is_staff: false,
    is_superuser: false,
    groups: [] as number[],
  })
  const [currentUsername] = useState<string | null>(() => {
    try {
      return localStorage.getItem('siem_username')
    } catch {
      return null
    }
  })
  useEffect(() => {
    let current = true
    setDirectoryReady(false)
    setDirectoryError(false)
    Promise.all([listUsers(), listGroups(), listPermissions({ common_only: true }), getRbacMe()])
      .then(([u, g, p, me]) => {
        if (!current) return
        if (![u, g, p].every(Array.isArray)) throw new Error('Invalid access management response')
        setUsers(u)
        setGroups(g)
        setPermissions(p)
        setCanWrite(me?.is_superuser === true)
        setDirectoryReady(true)
      }).catch(() => { if (current) setDirectoryError(true) })
    return () => { current = false }
  }, [directoryRevision])

  useEffect(() => {
    const group = groups.find((g) => g.id === selectedGroupId)
    if (group) setGroupNameDraft(group.name || '')
    else setGroupNameDraft('')
  }, [groups, selectedGroupId])

  useEffect(() => {
    const user = userAccess?.data?.user
    if (!user) {
      setUserDraft({
        id: undefined,
        username: '',
        email: '',
        first_name: '',
        last_name: '',
        is_active: true,
        is_staff: false,
        is_superuser: false,
        groups: [],
      })
      return
    }
    setUserDraft({
      id: user.public_id,
      username: user.username || '',
      email: user.email || '',
      first_name: (user as any).first_name || '',
      last_name: (user as any).last_name || '',
      is_active: (user as any).is_active ?? true,
      is_staff: user.is_staff ?? false,
      is_superuser: user.is_superuser ?? false,
      groups: Array.isArray(user.groups) ? user.groups : [],
    })
  }, [userAccess?.data])

  const groupMemberIds = users.filter((user) => selectedGroupId && user.groups?.includes(selectedGroupId)).map((user) => user.public_id)

  const permissionCategoryOptions = useMemo(() => {
    const labelMap: Record<string, string> = {
      tickets: 'Tickets',
      integrations: 'Integrations',
      alerts: 'Alerts',
      orchestrator: 'Orchestrator',
      correlation: 'Correlation',
      accounts: 'Accounts',
      ai_assistant: 'AI Assistant',
      cmdb: 'CMDB',
      users: 'Users',
    }
    const labels = Array.from(new Set(permissions.map((p) => p.app_label))).sort()
    return [
      { label: 'All', value: 'all' },
      ...labels.map((key) => ({ label: labelMap[key] || key, value: key })),
    ]
  }, [permissions])

  const filteredUsers = useMemo(() => {
    const keyword = userSearch.trim().toLowerCase()
    if (!keyword) return users
    return users.filter((u) => u.username.toLowerCase().includes(keyword))
  }, [userSearch, users])

  const sortedUsers = useMemo(() => {
    const list = [...filteredUsers]
    list.sort((a, b) => {
      if (a.is_superuser && !b.is_superuser) return -1
      if (!a.is_superuser && b.is_superuser) return 1
      return a.username.localeCompare(b.username)
    })
    return list
  }, [filteredUsers])

  const filteredGroups = useMemo(() => {
    const keyword = groupSearch.trim().toLowerCase()
    if (!keyword) return groups
    return groups.filter((g) => g.name.toLowerCase().includes(keyword))
  }, [groupSearch, groups])
  const groupMemberCounts = useMemo(() => {
    const counts: Record<number, number> = {}
    users.forEach((u) => {
      if (!Array.isArray(u.groups)) return
      u.groups.forEach((groupId) => {
        counts[groupId] = (counts[groupId] || 0) + 1
      })
    })
    return counts
  }, [users])

  const filteredUserPermissions = useMemo(() => {
    if (userPermissionFilter === 'all') return permissions
    return permissions.filter((p) => p.app_label === userPermissionFilter)
  }, [permissions, userPermissionFilter])

  const filteredGroupPermissions = useMemo(() => {
    if (groupPermissionFilter === 'all') return permissions
    return permissions.filter((p) => p.app_label === groupPermissionFilter)
  }, [permissions, groupPermissionFilter])

  const userCategoryLabel = useMemo(() => {
    return (permissionCategoryOptions.find((o) => o.value === userPermissionFilter)?.label || 'All') as string
  }, [permissionCategoryOptions, userPermissionFilter])

  const groupCategoryLabel = useMemo(() => {
    return (permissionCategoryOptions.find((o) => o.value === groupPermissionFilter)?.label || 'All') as string
  }, [permissionCategoryOptions, groupPermissionFilter])

  const userCategoryAssignedCount = useMemo(() => {
    const ids = new Set(filteredUserPermissions.map((p) => p.id))
    return userPermissionIds.filter((id) => ids.has(id)).length
  }, [filteredUserPermissions, userPermissionIds])

  const groupCategoryAssignedCount = useMemo(() => {
    const ids = new Set(filteredGroupPermissions.map((p) => p.id))
    return groupPermissionIds.filter((id) => ids.has(id)).length
  }, [filteredGroupPermissions, groupPermissionIds])

  const userPermissionTransferData = useMemo(() => {
    return filteredUserPermissions.map((p) => ({
      key: String(p.id),
      title: `${p.app_label}.${p.codename}`,
      description: p.name,
    }))
  }, [filteredUserPermissions])

  const groupPermissionTransferData = useMemo(() => {
    return filteredGroupPermissions.map((p) => ({
      key: String(p.id),
      title: `${p.app_label}.${p.codename}`,
      description: p.name,
    }))
  }, [filteredGroupPermissions])

  const directPermissionItems = userAccess?.data?.direct || []
  const groupPermissionItems = Array.from(new Map(userAccess?.data?.inherited.map((p) => [p.id, p])).values())
  const effectivePermissionItems = Array.from(new Map([...directPermissionItems, ...groupPermissionItems].map((p) => [p.id, p])).values())

  const groupMemberTransferData = useMemo(() => {
    return users.map((u) => ({
      key: String(u.public_id),
      title: u.username,
      description: u.email || (u.is_superuser ? 'Superuser' : u.is_staff ? 'Staff' : 'User'),
    }))
  }, [users])

  const setViewAsUser = () => {
    if (!selectedUserId || saving || !directoryReady) return
    const user = userAccess?.data?.user
    if (!user) return
    if (currentUsername && user.username === currentUsername) {
      message.warning('Select another account to preview its permissions')
      return
    }
    try {
      const effective = effectivePermissionItems.map((p) => `${p.app_label}.${p.codename}`)
      const payload = { userId: user.id, username: user.username, permissions: effective }
      localStorage.setItem('siem_impersonation', JSON.stringify(payload))
      window.dispatchEvent(new Event('siem_impersonation_changed'))
      message.success(`Previewing permissions for ${user.username}`)
    } catch (e: any) {
      message.error(e?.message || 'Failed to start permission preview')
    }
  }

  const userReady = directoryReady && !!userAccess?.data && userDraft.id === selectedUserId
  const groupReady = directoryReady && !!groupAccess?.data
  const canEditUser = userReady && canWrite && !saving
  const canEditGroup = groupReady && canWrite && !saving

  const write = async (action: string, operation: () => Promise<void>, refreshDirectory = true, onError?: (error: any) => boolean) => {
    if (!canWrite || !directoryReady || writeLock.current) return
    writeLock.current = true
    setSavingAction(action)
    try {
      await operation()
    } catch (error: any) {
      if (onError?.(error)) return
      const data = error?.response?.data
      const fieldErrors = data && typeof data === 'object'
        ? Object.values(data).flat().filter((value) => typeof value === 'string')
        : []
      message.error(error?.response?.status === 409
        ? 'Access changed since it was loaded. Review the refreshed assignments before retrying.'
        : data?.detail || data?.message || fieldErrors.join(' ') || error?.message || 'Could not save changes.')
    } finally {
      // A failed response can still follow a successful write. Reload before accepting edits.
      setRevision((value) => value + 1)
      if (refreshDirectory) {
        setDirectoryReady(false)
        setDirectoryRevision((value) => value + 1)
      }
      writeLock.current = false
      setSavingAction(null)
    }
  }

  const updateGroupMembers = async (direction: 'left' | 'right', ids: string[]) => {
    if (!selectedGroupId || !canEditGroup) return
    await write('members', async () => {
      const updates = ids.map(async (id) => {
        const current = users.find((user) => user.public_id === id)?.groups
        if (!Array.isArray(current)) throw new Error('Group membership is unavailable.')
        const next = direction === 'right' ? Array.from(new Set([...current, selectedGroupId])) : current.filter((gid) => gid !== selectedGroupId)
        await updateUserGroups(id, next, current)
      })
      const results = await Promise.allSettled(updates)
      const failed = results.filter((result) => result.status === 'rejected').length
      if (failed) throw new Error(`Could not confirm ${failed} of ${results.length} membership updates. Review the refreshed members before retrying.`)
      message.success('Group members updated')
    })
  }

  const handleCreateGroup = () => {
    const name = createGroupName.trim()
    if (!name) { message.warning('Group name is required'); return }
    return write('createGroup', async () => {
      const created = await createGroup({ name, permissions: [] })
      setSelectedGroupId(created.id)
      setCreateGroupOpen(false)
      setCreateGroupName('')
      message.success('Group created')
    })
  }

  const handleUpdateGroupName = () => {
    if (!selectedGroupId || !canEditGroup) return
    const name = groupNameDraft.trim()
    if (!name) { message.warning('Group name is required'); return }
    return write('groupName', async () => {
      await updateGroup(selectedGroupId, { name })
      message.success('Group updated')
    })
  }

  const handleDeleteGroup = () => {
    if (!selectedGroupId || !canEditGroup) return
    return write('groupDelete', async () => {
      await deleteGroup(selectedGroupId)
      setSelectedGroupId(groups.find((group) => group.id !== selectedGroupId)?.id)
      message.success('Group deleted')
    })
  }

  const updateAssignments = (target: 'user' | 'group', assign: boolean, ids: number[]) => {
    const isUser = target === 'user'
    const id = isUser ? selectedUserId : selectedGroupId
    if (!id || !(isUser ? canEditUser : canEditGroup)) return
    const original = isUser ? userPermissionIds : groupPermissionIds
    const changed = new Set(ids)
    const next = assign ? Array.from(new Set([...original, ...changed])) : original.filter((value) => !changed.has(value))
    return write('permissions', async () => {
      if (typeof id === 'string') await updateUserPermissions(id, next, original)
      else await updateGroupPermissions(id, next, original)
      message.success(isUser ? 'User permissions updated' : 'Group permissions updated')
    }, false)
  }

  const handleCreateUser = async () => {
    const payload = {
      username: createUserDraft.username.trim(),
      email: createUserDraft.email.trim() || undefined,
      first_name: createUserDraft.first_name.trim() || undefined,
      last_name: createUserDraft.last_name.trim() || undefined,
      is_active: createUserDraft.is_active,
      is_staff: createUserDraft.is_staff,
      is_superuser: createUserDraft.is_superuser,
      groups: createUserDraft.groups,
    }
    if (!payload.username) {
      message.warning('Username is required')
      return
    }
    return write('createUser', async () => {
      const created = await createUser(payload)
      setSelectedUserId(created.public_id)
      setCreateUserOpen(false)
      setCreateUserDraft({ username: '', email: '', first_name: '', last_name: '', is_active: true, is_staff: false, is_superuser: false, groups: [] })
      message.success('User created')
    })
  }

  const handleUpdateUser = () => {
    const user = userAccess?.data?.user
    if (!user || !canEditUser) return
    const username = userDraft.username.trim()
    if (!username) { message.warning('Username is required'); return }
    const changes: Parameters<typeof updateUser>[1] = {}
    if (username !== user.username) changes.username = username
    for (const key of ['email', 'first_name', 'last_name'] as const) {
      if (userDraft[key].trim() !== (user[key] || '')) changes[key] = userDraft[key].trim()
    }
    for (const key of ['is_active', 'is_staff', 'is_superuser'] as const) {
      if (userDraft[key] !== user[key]) changes[key] = userDraft[key]
    }
    const previousGroups = user.groups || []
    if (previousGroups.length !== userDraft.groups.length || previousGroups.some((id) => !userDraft.groups.includes(id))) {
      changes.groups = userDraft.groups
      changes.expected_group_ids = previousGroups
    }
    if (!Object.keys(changes).length) return
    return write('user', async () => {
      await updateUser(user.public_id, changes)
      message.success('User updated')
    })
  }

  const handleDeleteUser = () => {
    if (!selectedUserId || !canEditUser) return
    return write('userDelete', async () => {
      await deleteUser(selectedUserId)
      setSelectedUserId(users.find((user) => user.public_id !== selectedUserId)?.public_id)
      message.success('User deleted')
    })
  }

  const handleResetPassword = async () => {
    if (!selectedUserId || !canEditUser) return
    const newPassword = resetPasswordDraft.new_password.trim()
    const confirmPassword = resetPasswordDraft.confirm_password.trim()
    if (!newPassword) {
      message.warning('New password is required')
      return
    }
    if (newPassword !== confirmPassword) {
      message.warning('Passwords do not match')
      return
    }
    return write('resetPassword', async () => {
      setResetErrors({})
      await resetUserPassword(selectedUserId, { new_password: newPassword, confirm_password: confirmPassword })
      setResetPasswordOpen(false)
      setResetPasswordDraft({ new_password: '', confirm_password: '' })
      message.success('Password reset')
    }, false, (error) => {
      // Show the server's validation messages next to the fields, inside the dialog that stays open.
      const data = error?.response?.data
      const toList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((m): m is string => typeof m === 'string') : typeof value === 'string' ? [value] : [])
      const next = { new_password: toList(data?.new_password), confirm_password: toList(data?.confirm_password) }
      if (!next.new_password.length && !next.confirm_password.length) {
        const general = toList(data?.detail)[0] || toList(data?.non_field_errors)[0] || toList(data?.message)[0]
        if (!general) return false
        setResetErrors({ general })
        return true
      }
      setResetErrors(next)
      return true
    })
  }

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(sortedUsers.length / userPageSize))
    if (userPage > maxPage) setUserPage(maxPage)
  }, [sortedUsers.length, userPage, userPageSize])

  const retrySelection = <Button onClick={() => setRevision((value) => value + 1)}>Retry</Button>
  if (!directoryReady) {
    return directoryError
      ? <Alert type="error" message="Could not load access management." action={<Button onClick={() => setDirectoryRevision((value) => value + 1)}>Retry</Button>} />
      : <Card loading />
  }

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      {!canWrite && <Alert type="info" showIcon message="Only superusers can change accounts, groups and permissions." />}
      <Tabs
        data-tour="pm-tabs"
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key)}
        items={[
          {
            key: 'user',
            label: 'Users',
            children: (
              <Row gutter={12}>
                <Col span={7}>
                  <Card size="small" data-tour="pm-user-list">
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Input
                        placeholder="Search users"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                      />
                      <Button type="primary" icon={<PlusCircleOutlined />} disabled={!canWrite || saving} onClick={() => setCreateUserOpen(true)} data-tour="pm-user-create">
                        Create user
                      </Button>
                      <List
                        size="small"
                        bordered
                        dataSource={sortedUsers}
                        pagination={{
                          current: userPage,
                          pageSize: userPageSize,
                          showSizeChanger: true,
                          pageSizeOptions: ['10', '20', '50'],
                          size: 'small',
                          onChange: (page, pageSize) => {
                            setUserPage(page)
                            setUserPageSize(pageSize)
                          },
                        }}
                        locale={{ emptyText: 'No users found' }}
                        renderItem={(u) => (
                          <List.Item
                            onClick={() => { if (!writeLock.current) setSelectedUserId(u.public_id) }}
                            style={{
                              cursor: 'pointer',
                              background: u.public_id === selectedUserId ? 'var(--access-list-selected-bg, #f0f6ff)' : undefined,
                            }}
                          >
                            <Space>
                              <Typography.Text strong={u.public_id === selectedUserId}>{u.username}</Typography.Text>
                              {u.is_superuser ? <Tag color="red">Superuser</Tag> : null}
                              {!u.is_superuser && u.is_staff ? <Tag color="blue">Staff</Tag> : null}
                            </Space>
                          </List.Item>
                        )}
                        style={{ maxHeight: 420, overflow: 'auto' }}
                      />
                    </Space>
                  </Card>
                </Col>
                <Col span={17}>
                  {selectedUserId && !userReady ? (
                    userAccess?.failed ? <Alert type="error" message="Could not load the selected user." action={retrySelection} /> : <Card loading />
                  ) : selectedUserId ? (
                    <Card size="small" key={selectedUserId} data-tour="pm-user-detail">
                      <Tabs
                        activeKey={userTab}
                        onChange={setUserTab}
                        size="small"
                        items={[
                          {
                            key: 'profile',
                            label: 'Profile',
                            children: (
                              <div className="perm-profile">
                                <div className="perm-grid">
                                  <FloatingInput
                                    label="Username"
                                    disabled={!canEditUser}
                                    value={userDraft.username}
                                    onChange={(e) => setUserDraft((prev) => ({ ...prev, username: e.target.value }))}
                                  />
                                  <FloatingInput
                                    label="Email"
                                    disabled={!canEditUser}
                                    value={userDraft.email}
                                    onChange={(e) => setUserDraft((prev) => ({ ...prev, email: e.target.value }))}
                                  />
                                  <FloatingInput
                                    label="First name"
                                    disabled={!canEditUser}
                                    value={userDraft.first_name}
                                    onChange={(e) => setUserDraft((prev) => ({ ...prev, first_name: e.target.value }))}
                                  />
                                  <FloatingInput
                                    label="Last name"
                                    disabled={!canEditUser}
                                    value={userDraft.last_name}
                                    onChange={(e) => setUserDraft((prev) => ({ ...prev, last_name: e.target.value }))}
                                  />
                                </div>

                                <div className="perm-switches" role="group" aria-label="Account flags">
                                  <label className="perm-switch">
                                    <span><strong>Active</strong><small>Can sign in</small></span>
                                    <Switch
                                      disabled={!canEditUser}
                                      checked={userDraft.is_active}
                                      onChange={(v) => setUserDraft((prev) => ({ ...prev, is_active: v }))}
                                    />
                                  </label>
                                  <label className="perm-switch">
                                    <span><strong>Staff</strong><small>Admin access</small></span>
                                    <Switch
                                      disabled={!canEditUser}
                                      checked={userDraft.is_staff}
                                      onChange={(v) => setUserDraft((prev) => ({ ...prev, is_staff: v }))}
                                    />
                                  </label>
                                  <label className="perm-switch">
                                    <span><strong>Superuser</strong><small>Full access</small></span>
                                    <Switch
                                      disabled={!canEditUser}
                                      checked={userDraft.is_superuser}
                                      onChange={(v) => setUserDraft((prev) => ({ ...prev, is_superuser: v }))}
                                    />
                                  </label>
                                </div>

                                <div className="perm-field">
                                  <div className="perm-field-label">Groups</div>
                                  <Select
                                    mode="multiple"
                                    placeholder="Select groups"
                                    disabled={!canEditUser}
                                    value={userDraft.groups}
                                    onChange={(next) => setUserDraft((prev) => ({ ...prev, groups: next as number[] }))}
                                    style={{ width: '100%' }}
                                    options={groups.map((g) => ({ label: g.name, value: g.id }))}
                                  />
                                </div>

                                <div className="perm-actions">
                                  <Space wrap>
                                    <Button type="primary" onClick={handleUpdateUser} disabled={!canEditUser} loading={savingAction === 'user'}>
                                      Save changes
                                    </Button>
                                    <Button
                                      onClick={() => {
                                        setResetPasswordDraft({ new_password: '', confirm_password: '' })
                                        setResetErrors({})
                                        setResetPasswordOpen(true)
                                      }}
                                      disabled={!canEditUser}
                                    >
                                      Reset password
                                    </Button>
                                    <Button
                                      onClick={setViewAsUser}
                                      disabled={
                                        !userReady || saving ||
                                        (!!currentUsername &&
                                          users.find((u) => u.public_id === selectedUserId)?.username === currentUsername)
                                      }
                                    >
                                      Preview permissions
                                    </Button>
                                  </Space>
                                  <Popconfirm
                                    disabled={!canEditUser}
                                    title="Delete this user?"
                                    onConfirm={handleDeleteUser}
                                    okText="Delete"
                                    cancelText="Cancel"
                                  >
                                    <Button danger disabled={!canEditUser} loading={savingAction === 'userDelete'}>
                                      Delete user
                                    </Button>
                                  </Popconfirm>
                                </div>
                              </div>
                            ),
                          },
                          {
                            key: 'direct',
                            label: 'Direct permissions',
                            children: (
                              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                                <Space style={{ marginBottom: 8 }} align="center" wrap>
                                  <Select
                                    value={userPermissionFilter}
                                    onChange={(v) => setUserPermissionFilter(v)}
                                    style={{ width: 220 }}
                                    options={permissionCategoryOptions}
                                    suffixIcon={<FilterOutlined />}
                                    allowClear
                                    placeholder="Category"
                                  />
                                  <Badge count={`${userCategoryAssignedCount}/${filteredUserPermissions.length}`} />
                                  <Popconfirm
                                    title={`Assign ${userCategoryLabel} permissions?`}
                                    onConfirm={() => updateAssignments('user', true, filteredUserPermissions.map((p) => p.id))}
                                    okText="Assign"
                                    cancelText="Cancel"
                                    disabled={!canEditUser}
                                    placement="top"
                                  >
                                    <Tooltip title="Assign all permissions in the selected category" placement="bottom">
                                      <Button icon={<PlusCircleOutlined />} type="primary" disabled={!canEditUser}>
                                        Assign
                                      </Button>
                                    </Tooltip>
                                  </Popconfirm>
                                  <Popconfirm
                                    title={`Clear ${userCategoryLabel} permissions?`}
                                    onConfirm={() => updateAssignments('user', false, filteredUserPermissions.map((p) => p.id))}
                                    okText="Clear"
                                    cancelText="Cancel"
                                    disabled={!canEditUser}
                                    placement="top"
                                  >
                                    <Tooltip title="Remove all permissions in the selected category" placement="bottom">
                                      <Button icon={<DeleteOutlined />} danger disabled={!canEditUser}>
                                        Clear
                                      </Button>
                                    </Tooltip>
                                  </Popconfirm>
                                </Space>
                                <Transfer
                                  data-tour="pm-user-transfer"
                                  dataSource={userPermissionTransferData}
                                  titles={['Available', 'Assigned']}
                                  filterOption={(inputValue, item) =>
                                    `${item.title} ${item.description}`.toLowerCase().includes(String(inputValue).toLowerCase())
                                  }
                                  targetKeys={userPermissionIds.map(String)}
                                  onChange={(_, direction, keys) => updateAssignments('user', direction === 'right', keys.map(Number))}
                                  render={(item) => (
                                    <div>
                                      <div>{item.title}</div>
                                      <div style={{ color: 'var(--access-secondary-text, #7a7a7a)' }}>{item.description}</div>
                                    </div>
                                  )}
                                  listStyle={{ width: 260, height: 320 }}
                                  showSearch
                                  disabled={!canEditUser}
                                />
                              </Space>
                            ),
                          },
                          {
                            key: 'effective',
                            label: 'Effective permissions',
                            children: (
                              <Space direction="vertical" style={{ width: '100%' }} size={6}>
                                <Space wrap>
                                  <Tag color="blue">Direct: {directPermissionItems.length}</Tag>
                                  <Tag color="geekblue">From groups: {groupPermissionItems.length}</Tag>
                                  <Tag color="green">Effective: {effectivePermissionItems.length}</Tag>
                                </Space>
                                <List
                                  size="small"
                                  bordered
                                  dataSource={effectivePermissionItems}
                                  locale={{ emptyText: 'No effective permissions' }}
                                  renderItem={(p) => (
                                    <List.Item>
                                      <Space>
                                        <Typography.Text>{p.app_label}.{p.codename}</Typography.Text>
                                        <Typography.Text type="secondary">{p.name}</Typography.Text>
                                      </Space>
                                    </List.Item>
                                  )}
                                  style={{ maxHeight: 320, overflow: 'auto' }}
                                />
                              </Space>
                            ),
                          },
                        ]}
                      />
                    </Card>
                  ) : (
                    <Card size="small">
                      <Typography.Text type="secondary">Select a user to manage profile and permissions.</Typography.Text>
                    </Card>
                  )}
                </Col>
              </Row>
            ),
          },
          {
            key: 'groups',
            label: 'Groups',
            children: (
              <Row gutter={12}>
                <Col span={7}>
                  <Card size="small" data-tour="pm-group-list">
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Input
                        placeholder="Search groups"
                        value={groupSearch}
                        onChange={(e) => setGroupSearch(e.target.value)}
                      />
                      <Button type="primary" icon={<PlusCircleOutlined />} disabled={!canWrite || saving} onClick={() => setCreateGroupOpen(true)}>
                        Create group
                      </Button>
                      <List
                        size="small"
                        bordered
                        dataSource={filteredGroups}
                        locale={{ emptyText: 'No groups found' }}
                        renderItem={(g) => (
                          <List.Item
                            onClick={() => { if (!writeLock.current) setSelectedGroupId(g.id) }}
                            style={{
                              cursor: 'pointer',
                              background: g.id === selectedGroupId ? 'var(--access-list-selected-bg, #f0f6ff)' : undefined,
                            }}
                          >
                            <Space>
                              <Typography.Text strong={g.id === selectedGroupId}>{g.name}</Typography.Text>
                              <Tooltip title="Members">
                                <Tag color="blue">{groupMemberCounts[g.id] || 0}</Tag>
                              </Tooltip>
                            </Space>
                          </List.Item>
                        )}
                        style={{ maxHeight: 420, overflow: 'auto' }}
                      />
                    </Space>
                  </Card>
                </Col>
                <Col span={17}>
                  {selectedGroupId && !groupReady ? (
                    groupAccess?.failed ? <Alert type="error" message="Could not load the selected group." action={retrySelection} /> : <Card loading />
                  ) : selectedGroupId ? (
                    <Card size="small" key={selectedGroupId} data-tour="pm-group-detail">
                      <Tabs
                        activeKey={groupTab}
                        onChange={setGroupTab}
                        size="small"
                        items={[
                          {
                            key: 'details',
                            label: 'Details',
                            children: (
                              <Space direction="vertical" style={{ width: '100%' }} size={10}>
                                <Typography.Text type="secondary">Group name</Typography.Text>
                                <Input
                                  disabled={!canEditGroup}
                                  value={groupNameDraft}
                                  onChange={(e) => setGroupNameDraft(e.target.value)}
                                  placeholder="Group name"
                                />
                                <Space wrap>
                                  <Button type="primary" onClick={handleUpdateGroupName} disabled={!canEditGroup} loading={savingAction === 'groupName'}>
                                    Save changes
                                  </Button>
                                  <Popconfirm
                                    disabled={!canEditGroup}
                                    title="Delete this group?"
                                    onConfirm={handleDeleteGroup}
                                    okText="Delete"
                                    cancelText="Cancel"
                                  >
                                    <Button danger disabled={!canEditGroup} loading={savingAction === 'groupDelete'}>
                                      Delete group
                                    </Button>
                                  </Popconfirm>
                                </Space>
                              </Space>
                            ),
                          },
                          {
                            key: 'members',
                            label: 'Members',
                            children: (
                              <Space direction="vertical" style={{ width: '100%' }} size={10}>
                                <Transfer
                                  dataSource={groupMemberTransferData}
                                  titles={['Available', 'Members']}
                                  targetKeys={groupMemberIds}
                                  disabled={!canEditGroup}
                                  onChange={(_, direction, keys) => updateGroupMembers(direction, keys.map(String))}
                                  render={(item) => (
                                    <div>
                                      <div>{item.title}</div>
                                      <div style={{ color: 'var(--access-secondary-text, #7a7a7a)' }}>{item.description}</div>
                                    </div>
                                  )}
                                  listStyle={{ width: 260, height: 320 }}
                                  showSearch
                                />
                                <Typography.Text type="secondary">
                                  Use bulk selection to add or remove multiple members.
                                </Typography.Text>
                              </Space>
                            ),
                          },
                          {
                            key: 'permissions',
                            label: 'Group permissions',
                            children: (
                              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                                <Space style={{ marginBottom: 8 }} align="center" wrap>
                                  <Select
                                    value={groupPermissionFilter}
                                    onChange={(v) => setGroupPermissionFilter(v)}
                                    style={{ width: 220 }}
                                    options={permissionCategoryOptions}
                                    suffixIcon={<FilterOutlined />}
                                    allowClear
                                    placeholder="Category"
                                  />
                                  <Badge count={`${groupCategoryAssignedCount}/${filteredGroupPermissions.length}`} />
                                  <Popconfirm
                                    title={`Assign ${groupCategoryLabel} permissions?`}
                                    onConfirm={() => updateAssignments('group', true, filteredGroupPermissions.map((p) => p.id))}
                                    okText="Assign"
                                    cancelText="Cancel"
                                    disabled={!canEditGroup}
                                    placement="top"
                                  >
                                    <Tooltip title="Assign all permissions in the selected category" placement="bottom">
                                      <Button icon={<PlusCircleOutlined />} type="primary" disabled={!canEditGroup}>
                                        Assign
                                      </Button>
                                    </Tooltip>
                                  </Popconfirm>
                                  <Popconfirm
                                    title={`Clear ${groupCategoryLabel} permissions?`}
                                    onConfirm={() => updateAssignments('group', false, filteredGroupPermissions.map((p) => p.id))}
                                    okText="Clear"
                                    cancelText="Cancel"
                                    disabled={!canEditGroup}
                                    placement="top"
                                  >
                                    <Tooltip title="Remove all permissions in the selected category" placement="bottom">
                                      <Button icon={<DeleteOutlined />} danger disabled={!canEditGroup}>
                                        Clear
                                      </Button>
                                    </Tooltip>
                                  </Popconfirm>
                                </Space>
                                <Transfer
                                  data-tour="pm-group-transfer"
                                  dataSource={groupPermissionTransferData}
                                  titles={['Available', 'Assigned']}
                                  filterOption={(inputValue, item) =>
                                    `${item.title} ${item.description}`.toLowerCase().includes(String(inputValue).toLowerCase())
                                  }
                                  targetKeys={groupPermissionIds.map(String)}
                                  onChange={(_, direction, keys) => updateAssignments('group', direction === 'right', keys.map(Number))}
                                  render={(item) => (
                                    <div>
                                      <div>{item.title}</div>
                                      <div style={{ color: 'var(--access-secondary-text, #7a7a7a)' }}>{item.description}</div>
                                    </div>
                                  )}
                                  listStyle={{ width: 260, height: 320 }}
                                  showSearch
                                  disabled={!canEditGroup}
                                />
                              </Space>
                            ),
                          },
                        ]}
                      />
                    </Card>
                  ) : (
                    <Card size="small">
                      <Typography.Text type="secondary">Select a group to manage members, details, and permissions.</Typography.Text>
                    </Card>
                  )}
                </Col>
              </Row>
            ),
          },
        ]}
      />
      {guide}
      <Modal
        title="Create group"
        open={canWrite && createGroupOpen}
        onCancel={() => setCreateGroupOpen(false)}
        onOk={handleCreateGroup}
        okText="Create"
        confirmLoading={savingAction === 'createGroup'}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Typography.Text type="secondary">Group name</Typography.Text>
          <Input
            placeholder="Group name"
            value={createGroupName}
            onChange={(e) => setCreateGroupName(e.target.value)}
          />
        </Space>
      </Modal>
      <Modal
        title="Reset password"
        open={canWrite && resetPasswordOpen}
        onCancel={() => setResetPasswordOpen(false)}
        onOk={handleResetPassword}
        okText="Reset"
        confirmLoading={savingAction === 'resetPassword'}
      >
        <div className="perm-reset">
          {resetErrors.general ? <Alert type="error" showIcon message={resetErrors.general} style={{ marginBottom: 14 }} /> : null}
          <FloatingInput
            password
            label="New password"
            autoComplete="new-password"
            value={resetPasswordDraft.new_password}
            onChange={(e) => { setResetPasswordDraft((prev) => ({ ...prev, new_password: e.target.value })); setResetErrors((p) => ({ ...p, new_password: [] })) }}
            error={resetErrors.new_password?.length
              ? (resetErrors.new_password.length === 1 ? resetErrors.new_password[0] : <ul>{resetErrors.new_password.map((m) => <li key={m}>{m}</li>)}</ul>)
              : undefined}
            hint="At least 8 characters, not too common, not similar to the username."
          />
          <div style={{ height: 14 }} />
          <FloatingInput
            password
            label="Confirm password"
            autoComplete="new-password"
            value={resetPasswordDraft.confirm_password}
            onChange={(e) => { setResetPasswordDraft((prev) => ({ ...prev, confirm_password: e.target.value })); setResetErrors((p) => ({ ...p, confirm_password: [] })) }}
            error={resetErrors.confirm_password?.length ? resetErrors.confirm_password.join(' ') : undefined}
          />
        </div>
      </Modal>
      <Modal
        title="Create user"
        open={canWrite && createUserOpen}
        onCancel={() => setCreateUserOpen(false)}
        onOk={handleCreateUser}
        okText="Create"
        confirmLoading={savingAction === 'createUser'}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input
            placeholder="Username"
            value={createUserDraft.username}
            onChange={(e) => setCreateUserDraft((prev) => ({ ...prev, username: e.target.value }))}
          />
          <Input
            placeholder="Email"
            value={createUserDraft.email}
            onChange={(e) => setCreateUserDraft((prev) => ({ ...prev, email: e.target.value }))}
          />
          <Row gutter={12}>
            <Col span={12}>
              <Input
                placeholder="First name"
                value={createUserDraft.first_name}
                onChange={(e) => setCreateUserDraft((prev) => ({ ...prev, first_name: e.target.value }))}
              />
            </Col>
            <Col span={12}>
              <Input
                placeholder="Last name"
                value={createUserDraft.last_name}
                onChange={(e) => setCreateUserDraft((prev) => ({ ...prev, last_name: e.target.value }))}
              />
            </Col>
          </Row>
          <Space wrap>
            <Space>
              <Typography.Text type="secondary">Active</Typography.Text>
              <Switch
                checked={createUserDraft.is_active}
                onChange={(v) => setCreateUserDraft((prev) => ({ ...prev, is_active: v }))}
              />
            </Space>
            <Space>
              <Typography.Text type="secondary">Staff</Typography.Text>
              <Switch
                checked={createUserDraft.is_staff}
                onChange={(v) => setCreateUserDraft((prev) => ({ ...prev, is_staff: v }))}
              />
            </Space>
            <Space>
              <Typography.Text type="secondary">Superuser</Typography.Text>
              <Switch
                checked={createUserDraft.is_superuser}
                onChange={(v) => setCreateUserDraft((prev) => ({ ...prev, is_superuser: v }))}
              />
            </Space>
          </Space>
          <Select
            mode="multiple"
            placeholder="Assign groups"
            value={createUserDraft.groups}
            onChange={(next) => setCreateUserDraft((prev) => ({ ...prev, groups: next as number[] }))}
            style={{ width: '100%' }}
            options={groups.map((g) => ({ label: g.name, value: g.id }))}
          />
        </Space>
      </Modal>
    </Space>
  )
}

export default Permissions
