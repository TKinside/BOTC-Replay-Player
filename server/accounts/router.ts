import express from 'express'
import {
  createLoginRateLimiter,
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  SESSION_COOKIE_NAME,
  type LoginRateLimiter,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import {
  createWriteOriginGuard,
  extractUserSessionToken,
  resolveAuthenticatedUser,
  resolveRequestHostHeader,
  shouldReturnMobileSessionToken,
} from '../auth/requestAuth.ts'
import type { BackupScheduler } from '../cos/backupScheduler.ts'
import type { CosClient } from '../cos/client.ts'
import {
  buildClearUserSessionCookie,
  buildUserSessionCookie,
  type UserAccountStore,
} from './db.ts'
import {
  REGISTRATION_MODES,
  USER_ACCOUNT_STATUSES,
  validateAdminUserPatch,
  validateChangePasswordInput,
  validateCreateUserGroupInput,
  validateDeleteAccountInput,
  validateInviteCreateInput,
  validateLoginInput,
  validateRecoverInput,
  validateRegisterInput,
  validateSelfProfilePatch,
  validateUpdateUserGroupInput,
  type AuthUser,
  type RegistrationMode,
  type UserAccountStatus,
} from './schema.ts'

export interface AccountRouterOptions {
  userStore: UserAccountStore
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
  backupScheduler: BackupScheduler
  cosClient?: CosClient
  cosBackupConfigured: boolean
  cosMediaConfigured: boolean
  cookieSecure: boolean
  allowedOrigins?: readonly string[]
  registerLimiter?: LoginRateLimiter
  loginLimiter?: LoginRateLimiter
  recoverLimiter?: LoginRateLimiter
  onStatsGovernanceChanged?: () => void
  getMaintenanceState?: (req: express.Request) => unknown
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

function isMaintenanceBlocking(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false
  const obj = state as { enabled?: unknown; bypass?: unknown }
  if (obj.enabled === false) return false
  return obj.bypass !== true
}

interface RouterGuards {
  requireWriteOrigin: express.RequestHandler
  requirePublicMobileWriteOrigin: express.RequestHandler
  requireAdminWriteOrigin: express.RequestHandler
  requireAdminAuth: express.RequestHandler
  getCurrentUser: (req: express.Request) => { user: AuthUser; tokenHash: string } | null
}

function createGuards(options: AccountRouterOptions): RouterGuards {
  const requireWriteOrigin = createWriteOriginGuard({
    allowedOrigins: options.allowedOrigins,
  })
  const requirePublicMobileWriteOrigin = createWriteOriginGuard({
    allowedOrigins: options.allowedOrigins,
    allowUnauthenticatedMobileClient: true,
  })
  const requireAdminWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader = resolveRequestHostHeader(req)
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[SESSION_COOKIE_NAME]
    if (!token || !options.adminSessionStore.findValidSession(hashSessionToken(token))) {
      res.status(401).json({ error: '未登录或管理员会话已过期' })
      return
    }
    next()
  }

  const getCurrentUser = (req: express.Request) => {
    const current = resolveAuthenticatedUser(req, options.userStore)
    return current ? { user: current.user, tokenHash: current.tokenHash } : null
  }

  return {
    requireWriteOrigin,
    requirePublicMobileWriteOrigin,
    requireAdminWriteOrigin,
    requireAdminAuth,
    getCurrentUser,
  }
}

function mountPublicAndAuthRoutes(
  router: express.Router,
  options: AccountRouterOptions,
  guards: RouterGuards,
  limiters: {
    register: LoginRateLimiter
    login: LoginRateLimiter
    recover: LoginRateLimiter
  },
): void {
  router.get('/api/capabilities', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const maintenance = options.getMaintenanceState?.(req) ?? null
    const current = isMaintenanceBlocking(maintenance)
      ? null
      : guards.getCurrentUser(req)
    const authFields = isMaintenanceBlocking(maintenance)
      ? {}
      : {
          authenticated: current !== null,
          user: current?.user ?? null,
        }
    res.status(200).json({
      available: true,
      auth: true,
      sync: true,
      social: true,
      liveBridge:
        current?.user.experimentalFeatures.includes('grimoire_live_bridge') === true,
      scriptMaker:
        current?.user.experimentalFeatures.includes('script_maker') === true,
      media: options.cosMediaConfigured,
      registrationMode: options.userStore.getRegistrationMode(),
      cosBackupConfigured: options.cosBackupConfigured,
      cosMediaConfigured: options.cosMediaConfigured,
      maintenance,
      ...authFields,
    })
  })

  router.get('/api/auth/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const current = guards.getCurrentUser(req)
    res.status(200).json({
      authenticated: current !== null,
      user: current?.user ?? null,
    })
  })

  router.post(
    '/api/auth/register',
    guards.requirePublicMobileWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const mode = options.userStore.getRegistrationMode()
      if (mode === 'closed') {
        res.status(403).json({ error: '站点当前已暂停新用户注册' })
        return
      }
      const ip = getClientIp(req)
      const limit = limiters.register.check(ip)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        res.status(429).json({
          error: `注册操作过于频繁，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        })
        return
      }
      const checked = validateRegisterInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      if ('honeypot' in checked) {
        res.status(201).json({ ok: true })
        return
      }
      const reg = options.userStore.registerUser({
        ...checked.value,
        requireInvite: mode === 'invite_only',
      })
      if (!reg.ok) {
        limiters.register.recordFailure(ip)
        res.status(reg.status).json({ error: reg.error })
        return
      }
      options.userStore.purgeExpiredUserSessions()
      const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null
      const token = options.userStore.createUserSession(reg.user.id, ua)
      res.setHeader('Set-Cookie', buildUserSessionCookie(token, options.cookieSecure))
      const includeSessionToken = shouldReturnMobileSessionToken(req, options.allowedOrigins)
      res.status(201).json({
        user: reg.user,
        recoveryCodes: reg.recoveryCodes,
        ...(includeSessionToken ? { sessionToken: token } : {}),
      })
    },
  )

  router.post(
    '/api/auth/login',
    guards.requirePublicMobileWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const ip = getClientIp(req)
      const limit = limiters.login.check(ip)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        res.status(429).json({
          error: `登录尝试过于频繁，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        })
        return
      }
      const checked = validateLoginInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const auth = options.userStore.authenticateUser(
        checked.value.identifier,
        checked.value.password,
      )
      if (!auth.ok) {
        limiters.login.recordFailure(ip)
        res.status(auth.status).json({ error: auth.error })
        return
      }
      limiters.login.reset(ip)
      options.userStore.purgeExpiredUserSessions()
      const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null
      const token = options.userStore.createUserSession(auth.user.id, ua)
      res.setHeader('Set-Cookie', buildUserSessionCookie(token, options.cookieSecure))
      const includeSessionToken = shouldReturnMobileSessionToken(req, options.allowedOrigins)
      res.status(200).json({
        user: auth.user,
        ...(includeSessionToken ? { sessionToken: token } : {}),
      })
    },
  )

  router.post('/api/auth/logout', guards.requireWriteOrigin, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const extracted = extractUserSessionToken(req)
    if (extracted) {
      options.userStore.deleteUserSession(hashSessionToken(extracted.token))
    }
    res.setHeader('Set-Cookie', buildClearUserSessionCookie(options.cookieSecure))
    res.status(200).json({ authenticated: false })
  })

  router.post(
    '/api/auth/recover',
    guards.requirePublicMobileWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const ip = getClientIp(req)
      const limit = limiters.recover.check(ip)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        res.status(429).json({
          error: `尝试过于频繁，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        })
        return
      }
      const checked = validateRecoverInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.userStore.recoverPasswordWithCode(
        checked.value.handle,
        checked.value.recoveryCode,
        checked.value.newPassword,
      )
      if (!result.ok) {
        limiters.recover.recordFailure(ip)
        res.status(result.status).json({ error: result.error })
        return
      }
      limiters.recover.reset(ip)
      const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null
      const token = options.userStore.createUserSession(result.user.id, ua)
      res.setHeader('Set-Cookie', buildUserSessionCookie(token, options.cookieSecure))
      const includeSessionToken = shouldReturnMobileSessionToken(req, options.allowedOrigins)
      res.status(200).json({
        user: result.user,
        recoveryCodesRemaining: result.recoveryCodesRemaining,
        ...(includeSessionToken ? { sessionToken: token } : {}),
      })
    },
  )

  router.patch(
    '/api/auth/me',
    guards.requireWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const current = guards.getCurrentUser(req)
      if (!current) {
        res.status(401).json({ error: '请先登录账号' })
        return
      }
      const checked = validateSelfProfilePatch(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const updated = options.userStore.updateSelfProfile(current.user.id, checked.value)
      if (!updated.ok) {
        res.status(updated.status).json({ error: updated.error })
        return
      }
      res.status(200).json({ user: updated.user })
    },
  )

  router.post(
    '/api/auth/change-password',
    guards.requireWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const current = guards.getCurrentUser(req)
      if (!current) {
        res.status(401).json({ error: '请先登录账号' })
        return
      }
      const checked = validateChangePasswordInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.userStore.changePassword(
        current.user.id,
        checked.value.currentPassword,
        checked.value.newPassword,
      )
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  router.post(
    '/api/auth/regenerate-recovery-codes',
    guards.requireWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const current = guards.getCurrentUser(req)
      if (!current) {
        res.status(401).json({ error: '请先登录账号' })
        return
      }
      const currentPassword =
        typeof (req.body as { currentPassword?: unknown } | undefined)?.currentPassword ===
        'string'
          ? (req.body as { currentPassword: string }).currentPassword
          : ''
      if (!currentPassword) {
        res.status(400).json({ error: '请输入当前密码以重置恢复码' })
        return
      }
      const result = options.userStore.regenerateRecoveryCodes(
        current.user.id,
        currentPassword,
      )
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json({ recoveryCodes: result.recoveryCodes })
    },
  )

  router.delete(
    '/api/auth/me',
    guards.requireWriteOrigin,
    express.json({ limit: '16kb' }),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const current = guards.getCurrentUser(req)
      if (!current) {
        res.status(401).json({ error: '请先登录账号' })
        return
      }
      const checked = validateDeleteAccountInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      let result: ReturnType<typeof options.userStore.deleteUserSelf>
      try {
        result = options.userStore.deleteUserSelf(
          current.user.id,
          checked.value.currentPassword,
          checked.value.confirmHandle,
        )
      } catch (err) {
        const summary =
          err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error'
        console.error('[accounts] deleteUserSelf failed:', summary)
        res.status(500).json({ error: '注销账号失败，请稍后重试' })
        return
      }
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.setHeader('Set-Cookie', buildClearUserSessionCookie(options.cookieSecure))
      options.onStatsGovernanceChanged?.()
      if (
        options.cosClient &&
        options.cosClient.config.mediaConfigured &&
        result.deletedCosKeys.length > 0
      ) {
        await Promise.allSettled(
          result.deletedCosKeys.map((key) =>
            options.cosClient!.deleteObject(options.cosClient!.config.mediaBucket, key),
          ),
        )
      }
      res.status(200).json({ ok: true })
    },
  )
}

function mountAdminAccountRoutes(
  router: express.Router,
  options: AccountRouterOptions,
  guards: RouterGuards,
): void {
  router.get('/api/admin/settings/registration', guards.requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({ registrationMode: options.userStore.getRegistrationMode() })
  })

  router.patch(
    '/api/admin/settings/registration',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    express.json({ limit: '8kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const raw = (req.body as { registrationMode?: unknown } | undefined)?.registrationMode
      if (typeof raw !== 'string' || !(REGISTRATION_MODES as readonly string[]).includes(raw)) {
        res.status(400).json({ error: '无效的注册模式' })
        return
      }
      const next = options.userStore.setRegistrationMode(raw as RegistrationMode)
      res.status(200).json({ registrationMode: next })
    },
  )

  router.get('/api/admin/groups', guards.requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({ items: options.userStore.listGroups() })
  })

  router.post(
    '/api/admin/groups',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const checked = validateCreateUserGroupInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.userStore.createGroup(checked.value)
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(201).json({ group: result.group })
    },
  )

  router.patch(
    '/api/admin/groups/:id',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      const checked = validateUpdateUserGroupInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.userStore.updateGroup(id, checked.value)
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json({ group: result.group })
    },
  )

  router.delete(
    '/api/admin/groups/:id',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      const result = options.userStore.deleteGroup(id)
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json({ ok: true, migratedUsers: result.migratedUsers })
    },
  )

  router.get('/api/admin/invites', guards.requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({ items: options.userStore.listInviteCodes() })
  })

  router.post(
    '/api/admin/invites',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const checked = validateInviteCreateInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.userStore.createInviteCodes(checked.value)
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(201).json({ created: result.created })
    },
  )

  router.delete(
    '/api/admin/invites/:id',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      if (!options.userStore.revokeInviteCode(id)) {
        res.status(404).json({ error: '邀请码不存在或已作废' })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  router.get('/api/admin/users', guards.requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const q = typeof req.query.q === 'string' ? req.query.q : undefined
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : ''
    const status = (USER_ACCOUNT_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as UserAccountStatus)
      : undefined
    const groupId = typeof req.query.groupId === 'string' ? req.query.groupId : undefined
    const page = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1
    const pageSize =
      typeof req.query.pageSize === 'string' ? Number.parseInt(req.query.pageSize, 10) : 20
    res.status(200).json(options.userStore.listUsersAdmin({ q, status, groupId, page, pageSize }))
  })

  router.patch(
    '/api/admin/users/:id',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      const checked = validateAdminUserPatch(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const updated = options.userStore.updateUserAdmin(id, checked.value)
      if (!updated.ok) {
        res.status(updated.status).json({ error: updated.error })
        return
      }
      if (checked.value.statsExcluded !== undefined || checked.value.status !== undefined) {
        options.onStatsGovernanceChanged?.()
      }
      res.status(200).json({ user: updated.user })
    },
  )

  router.post(
    '/api/admin/users/:id/reset-password',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      const result = options.userStore.resetUserPasswordAdmin(id)
      if (!result) {
        res.status(404).json({ error: '账号不存在' })
        return
      }
      res.status(200).json(result)
    },
  )

  router.get('/api/admin/backups', guards.requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({
      status: options.backupScheduler.getStatus(),
      runs: options.backupScheduler.listRuns(20),
    })
  })

  router.post(
    '/api/admin/backups/run',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const result = await options.backupScheduler.runBackupNow('manual')
      res.status(result.ok ? 200 : 400).json({
        ok: result.ok,
        run: result.run,
        error: result.error,
        status: options.backupScheduler.getStatus(),
        runs: options.backupScheduler.listRuns(20),
      })
    },
  )
}

/** Mount capabilities probe, user auth/recovery endpoints, and admin account/backup APIs. */
export function createAccountRouter(options: AccountRouterOptions): express.Router {
  const router = express.Router()
  const guards = createGuards(options)
  const limiters = {
    register:
      options.registerLimiter ??
      createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 5 }),
    login:
      options.loginLimiter ??
      createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 10 }),
    recover:
      options.recoverLimiter ??
      createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 5 }),
  }

  mountPublicAndAuthRoutes(router, options, guards, limiters)
  mountAdminAccountRoutes(router, options, guards)

  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const typed = err as { type?: string }
      if (typed?.type === 'entity.too.large') {
        res.status(413).json({ error: '请求内容超出大小限制' })
        return
      }
      if (typed?.type === 'entity.parse.failed') {
        res.status(400).json({ error: '请求体 JSON 格式无效' })
        return
      }
      next(err)
    },
  )

  return router
}
