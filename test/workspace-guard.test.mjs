/**
 * 工作区归属守卫的测试（多租户 fence）。
 *
 * 覆盖的每一条都对应一个真实的攻击面：
 *
 * - 跨租户 `cwd` —— 本插件在宿主进程里以 operator 身份直接写盘，容器隔离
 *   在这里不生效，所以"别人的目录"必须由这里拒绝；
 * - symlink 逃逸 —— 租户可以在自己目录里放一个指向别人目录的软链；
 * - `..` 穿越、相对路径、不存在的路径；
 * - **身份缺失必须是拒绝**，绝不能被当成放行；
 * - 身份库故障必须可与"未登录"区分（503 而不是 401）。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  denialMessage,
  guardPath,
  isInside,
  resolveIdentity,
  WorkspaceDeniedError,
  requireOwnedPath,
} from '../lib/shared/workspace-guard.js'

const tmp = mkdtempSync(join(tmpdir(), 'skillmcp-guard-'))
test.after(() => rmSync(tmp, { recursive: true, force: true }))

// 两个租户，模拟 /data/sandbox/workspaces/<工号>
const PARENT = join(tmp, 'workspaces')
const ALICE = '819031737'
const BOB = '815061080'
mkdirSync(join(PARENT, ALICE, 'proj'), { recursive: true })
mkdirSync(join(PARENT, BOB, 'secret'), { recursive: true })
writeFileSync(join(PARENT, BOB, 'secret', 'private.txt'), 'top secret')

const parents = [PARENT]

function identityOf(username) {
  return { username, isAdmin: false, roots: parents.map((p) => join(p, username)) }
}

/** 一个 connection，其 currentUser 由表驱动。 */
function connectionFor(table, { down = false } = {}) {
  return {
    async currentUser(request) {
      if (down) {
        const error = new Error('identity store is unavailable')
        error.name = 'IdentityUnavailableError'
        throw error
      }
      const user = table[request?.headers?.['bi-token']]
      if (user === undefined) return undefined
      return {
        token: request.headers['bi-token'],
        user,
        workspaceRoots: parents.map((p) => join(p, user.username)),
      }
    },
  }
}

function req(token) {
  return { headers: token === undefined ? {} : { 'bi-token': token } }
}

test('isInside 认自身与后代，拒绝兄弟与穿越', () => {
  const a = join(PARENT, ALICE)
  assert.equal(isInside(a, a), true)
  assert.equal(isInside(join(a, 'proj'), a), true)
  assert.equal(isInside(join(PARENT, BOB), a), false)
  // 前缀相近但不是后代
  assert.equal(isInside(a + '2', a), false)
  assert.equal(isInside(join(a, '..', BOB), a), false)
})

test('自己工作区内的路径通过，并被规范化为真实路径', async () => {
  const result = await guardPath(join(PARENT, ALICE, 'proj'), identityOf(ALICE))
  assert.equal(result.ok, true)
  assert.equal(result.path, join(PARENT, ALICE, 'proj'))
})

test('跨租户路径被拒绝', async () => {
  const result = await guardPath(join(PARENT, BOB, 'secret'), identityOf(ALICE))
  assert.equal(result.ok, false)
  assert.equal(result.denial.kind, 'out-of-workspace')
})

test('symlink 指向别的租户时被拒绝（realpath 而非字符串前缀）', async () => {
  // 租户在自己目录里放一个软链指向 BOB 的目录
  const link = join(PARENT, ALICE, 'escape')
  symlinkSync(join(PARENT, BOB, 'secret'), link, 'dir')
  try {
    // 字面上它在 ALICE 树下，只有 realpath 能看出来
    assert.equal(isInside(link, join(PARENT, ALICE)), true)
    const result = await guardPath(link, identityOf(ALICE))
    assert.equal(result.ok, false)
    assert.equal(result.denial.kind, 'out-of-workspace')
  } finally {
    rmSync(link, { recursive: true, force: true })
  }
})

test('.. 穿越被拒绝', async () => {
  const result = await guardPath(join(PARENT, ALICE, '..', BOB, 'secret'), identityOf(ALICE))
  assert.equal(result.ok, false)
  assert.equal(result.denial.kind, 'out-of-workspace')
})

test('相对路径、空路径、不存在的路径都被拒绝', async () => {
  const id = identityOf(ALICE)
  for (const bad of ['', '   ', 'proj', './proj', join(PARENT, ALICE, 'does-not-exist')]) {
    const result = await guardPath(bad, id)
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(bad)}`)
    assert.equal(result.denial.kind, 'bad-path')
  }
  const none = await guardPath(undefined, id)
  assert.equal(none.ok, false)
})

test('系统目录永远不在工作区内', async () => {
  for (const path of ['/etc', '/tmp', '/root/.dsh', '/']) {
    const result = await guardPath(path, identityOf(ALICE))
    assert.equal(result.ok, false, `expected rejection for ${path}`)
  }
})

test('resolveIdentity：已登录返回用户名', async () => {
  const connection = connectionFor({ tok_alice: { username: ALICE, isAdmin: false } })
  const result = await resolveIdentity(connection, req('tok_alice'))
  assert.equal(result.ok, true)
  assert.equal(result.user.username, ALICE)
})

test('resolveIdentity：未知 token 是未登录，不是放行', async () => {
  const connection = connectionFor({})
  const result = await resolveIdentity(connection, req('bogus'))
  assert.equal(result.ok, false)
  assert.equal(result.denial.kind, 'unauthenticated')
})

test('resolveIdentity：connection 上没有身份服务时拒绝（fail closed）', async () => {
  // 关键回归：插件先于 dsh-mu-sandbox 挂载、或宿主版本过旧
  for (const connection of [undefined, null, {}, { requestRejection() {} }]) {
    const result = await resolveIdentity(connection, req('tok_alice'))
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(connection)}`)
    assert.equal(result.denial.kind, 'no-identity-service')
  }
})

test('resolveIdentity：身份库故障抛出的错误被归为 identity-unavailable', async () => {
  const connection = connectionFor({}, { down: true })
  const result = await resolveIdentity(connection, req('tok_alice'))
  assert.equal(result.ok, false)
  assert.equal(result.denial.kind, 'identity-unavailable')
})

test('resolveIdentity 支持 currentUserOf（ALS 形态）', async () => {
  const connection = { currentUserOf: () => ({ user: { username: ALICE, isAdmin: false }, workspaceRoots: [join(PARENT, ALICE)] }) }
  const result = await resolveIdentity(connection, req(undefined))
  assert.equal(result.ok, true)
  assert.equal(result.user.username, ALICE)
})

test('requireOwnedPath 越界时抛出带结构化原因的异常', async () => {
  await assert.rejects(
    () => requireOwnedPath(join(PARENT, BOB, 'secret'), identityOf(ALICE)),
    (error) => error instanceof WorkspaceDeniedError && error.denial.kind === 'out-of-workspace',
  )
})

test('拒绝文案不泄露其他租户的目录名', async () => {
  const result = await guardPath(join(PARENT, BOB, 'secret'), identityOf(ALICE))
  const message = denialMessage(result.denial)
  assert.ok(!message.includes(BOB), `message must not name the other tenant: ${message}`)
  assert.ok(!message.includes('secret'), `message must not name the other path: ${message}`)
})

test('roots 随身份下发，本插件不自行推导布局', async () => {
  const connection = connectionFor({ tok_alice: { username: ALICE, isAdmin: false } })
  const result = await resolveIdentity(connection, req('tok_alice'))
  assert.equal(result.ok, true)
  assert.deepEqual(result.roots, [join(PARENT, ALICE)])
})

test('身份没有下发给 roots 时为空列表，且任何路径都被拒绝（绝不当成"不限制"）', async () => {
  const connection = { async currentUser() { return { user: { username: ALICE } } } }
  const result = await resolveIdentity(connection, req('tok_alice'))
  assert.equal(result.ok, true)
  assert.deepEqual(result.roots, [])
  const guarded = await guardPath(join(PARENT, ALICE, 'proj'), { username: ALICE, isAdmin: false, roots: [] })
  assert.equal(guarded.ok, false)
})

test('管理员同样受工作区约束（不因 isAdmin 放行）', async () => {
  // 审计模式的跨租户读能力由 dsh-mu-sandbox 单独提供；这里的写操作
  // 不因为调用者是管理员就跳过归属校验。
  const admin = { username: ALICE, isAdmin: true, roots: parents.map((p) => join(p, ALICE)) }
  const result = await guardPath(join(PARENT, BOB, 'secret'), admin)
  assert.equal(result.ok, false)
})
