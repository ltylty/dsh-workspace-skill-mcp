/**
 * `skills` 域每个入口的工作区归属校验（端到端，经过 manager 层）。
 *
 * 守卫单测证明了 `guardPath` 本身是对的；这里证明它**确实被接在了每个
 * 入口上**——这正是本次修复的核心，因为漏洞的本质不是"校验写错了"，
 * 而是"校验根本不存在"。
 *
 * 每个 endpoint 单独断言：跨租户 `cwd` 必须失败，自己的 `cwd` 必须成功。
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createService } from '../lib/skills/manager.js'
import { handleEndpoint } from '../lib/remote.js'

const tmp = mkdtempSync(join(tmpdir(), 'skillmcp-manager-'))
test.after(() => rmSync(tmp, { recursive: true, force: true }))

const PARENT = join(tmp, 'workspaces')
const ALICE = '819031737'
const BOB = '815061080'
const ALICE_WS = join(PARENT, ALICE, 'proj')
const BOB_WS = join(PARENT, BOB, 'secret')
mkdirSync(ALICE_WS, { recursive: true })
mkdirSync(BOB_WS, { recursive: true })


const USERS = {
  tok_alice: { username: ALICE, isAdmin: false },
  tok_bob: { username: BOB, isAdmin: false },
}

function connection() {
  return {
    async currentUser(request) {
      const user = USERS[request?.headers?.['bi-token']]
      if (user === undefined) return undefined
      // 身份提供方同时下发该账号拥有的宿主目录
      return {
        token: request.headers['bi-token'],
        user,
        workspaceRoots: [join(PARENT, user.username)],
      }
    },
  }
}

function requestFor(token) {
  return { headers: token === undefined ? {} : { 'bi-token': token } }
}

// handleEndpoint 期望 { skills } 形状；createService 返回的就是 skills 域本身。
const domain = createService({ connection: connection() })
const service = { skills: domain }

const FLAT_SPEC = {
  name: 'demo',
  description: 'demo skill',
  invocation: { 'disable-model-invocation': false, 'user-invocable': true },
}
const BODY = '# demo\n\nhello\n'

test('skills.create：跨租户 cwd 被拒绝，且没有写盘', async () => {
  const result = await handleEndpoint(
    service,
    'skills.create',
    { cwd: BOB_WS, format: 'flat', spec: FLAT_SPEC, body: BODY },
    requestFor('tok_alice'),
  )
  assert.equal(result.ok, true)
  assert.equal(result.value.ok, false)
  assert.match(result.value.errors.join(' '), /不在当前用户的工作区内/)
  // 关键：拒绝必须是"根本没写"，而不是"写了再删"
  assert.equal(existsSync(join(BOB_WS, '.agents')), false)
})

test('skills.create：自己的 cwd 成功', async () => {
  const result = await handleEndpoint(
    service,
    'skills.create',
    { cwd: ALICE_WS, format: 'flat', spec: FLAT_SPEC, body: BODY },
    requestFor('tok_alice'),
  )
  assert.equal(result.value.ok, true)
  // 项目根是"向上找"出来的：ALICE_WS 本身没有项目标记，上溯在 stopAt
  // （调用者的根）停住，所以技能落在 ALICE 根下。用返回的 path 断言，
  // 不绑定具体层级——关键是它**在调用者自己的树内**。
  const written = result.value.path
  assert.equal(existsSync(written), true)
  assert.ok(written.startsWith(join(PARENT, ALICE)), `written path ${written} must stay in the caller tree`)
})

test('skills.list：跨租户返回错误而不是内容', async () => {
  const result = await handleEndpoint(service, 'skills.list', { cwd: BOB_WS }, requestFor('tok_alice'))
  assert.equal(result.value.ok, false)
})

test('skills.read / update / remove / setEnabled / setInvocation：跨租户全部被拒', async () => {
  for (const [endpoint, payload] of [
    ['skills.read', { cwd: BOB_WS, name: 'demo' }],
    ['skills.update', { cwd: BOB_WS, name: 'demo', spec: FLAT_SPEC, body: BODY }],
    ['skills.remove', { cwd: BOB_WS, name: 'demo' }],
    ['skills.setEnabled', { cwd: BOB_WS, name: 'demo', enabled: false }],
    ['skills.setInvocation', { cwd: BOB_WS, name: 'demo', modelInvocable: true, userInvocable: true }],
  ]) {
    const result = await handleEndpoint(service, endpoint, payload, requestFor('tok_alice'))
    assert.equal(result.value.ok, false, `${endpoint} must reject a foreign cwd`)
    assert.match(result.value.errors.join(' '), /不在当前用户的工作区内/, endpoint)
  }
})

test('skills.install：跨租户 cwd 被拒绝', async () => {
  const result = await handleEndpoint(
    service,
    'skills.install',
    { cwd: BOB_WS, files: [{ path: 'demo.md', content: Buffer.from(BODY).toString('base64') }] },
    requestFor('tok_alice'),
  )
  assert.equal(result.value.ok, false)
  assert.equal(existsSync(join(BOB_WS, '.agents')), false)
})

test('skills.export：cwd 合法但 destDir 越界同样被拒绝', async () => {
  // 这是独立于 cwd 的第二条路径：destDir 不校验就等于任意路径写
  const result = await handleEndpoint(
    service,
    'skills.export',
    { cwd: ALICE_WS, name: 'demo', destDir: BOB_WS },
    requestFor('tok_alice'),
  )
  assert.equal(result.value.ok, false)
  assert.match(result.value.errors.join(' '), /不在当前用户的工作区内/)
})

test('skills.export：destDir 落在自己工作区内时成功', async () => {
  const dest = join(ALICE_WS, 'out')
  mkdirSync(dest, { recursive: true })
  const result = await handleEndpoint(
    service,
    'skills.export',
    { cwd: ALICE_WS, name: 'demo', destDir: dest },
    requestFor('tok_alice'),
  )
  assert.equal(result.value.ok, true)
  assert.equal(existsSync(join(dest, 'demo.md')), true)
})

test('未登录调用被拒绝', async () => {
  for (const token of [undefined, 'bogus']) {
    const result = await handleEndpoint(service, 'skills.list', { cwd: ALICE_WS }, requestFor(token))
    assert.equal(result.value.ok, false)
    assert.match(result.value.errors.join(' '), /未登录|工作区校验不可用/)
  }
})

test('没有身份服务时拒绝（fail closed），不会退化成放行', async () => {
  // 模拟宿主版本过旧 / dsh-mu-sandbox 未启用
  const bare = { skills: createService({ connection: {} }) }
  const result = await handleEndpoint(bare, 'skills.list', { cwd: ALICE_WS }, requestFor('tok_alice'))
  assert.equal(result.value.ok, false)
  assert.match(result.value.errors.join(' '), /工作区校验不可用/)
})

test('mcp.* endpoint 已移除，且不再触碰磁盘', async () => {
  const before = readdirSync(BOB_WS).length
  for (const endpoint of ['mcp.list', 'mcp.upsert', 'mcp.remove', 'mcp.setEnabled', 'mcp.status']) {
    const result = await handleEndpoint(service, endpoint, { cwd: ALICE_WS, key: 'x' }, requestFor('tok_alice'))
    assert.equal(result.value.ok, false, `${endpoint} must be gone`)
    assert.match(result.value.errors.join(' '), /removed/, endpoint)
  }
  assert.equal(readdirSync(BOB_WS).length, before)
})

test('未知 endpoint 被拒绝', async () => {
  const result = await handleEndpoint(service, 'skills.deleteEverything', {}, requestFor('tok_alice'))
  assert.equal(result.value.ok, false)
  assert.match(result.value.errors.join(' '), /unknown endpoint/)
})

test('BOB 能操作自己的目录（确认拒绝不是一律失败）', async () => {
  writeFileSync(join(BOB_WS, 'marker.txt'), 'bob')
  const result = await handleEndpoint(service, 'skills.list', { cwd: BOB_WS }, requestFor('tok_bob'))
  // 成功时 list 直接返回摘要数组（没有 .agents/skills 时为空数组）
  assert.equal(Array.isArray(result.value), true)
  assert.equal(result.value.length, 0)
})
