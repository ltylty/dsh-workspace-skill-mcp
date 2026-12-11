/**
 * 回归：本轮修复的七个问题。
 *
 * 1. symlink 仍可越界读取/导出（条目级 realpath）
 * 2. 无项目标记时回退到原始 cwd（不是 stopAt）
 * 3. connection 晚就位不再导致永久失败
 * 4. symlink workspace parent 下合法路径不被误拒
 * 5. `..foo` 这类合法目录不被误拒
 * 6. roots 由提供方规范化（在 dsh-mu-sandbox 侧测，这里测消费方兜底）
 * 7. 重复安装后的清理顺序（在 dsh-mu-sandbox 侧测）
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createService } from '../lib/skills/manager.js'
import { handleEndpoint } from '../lib/remote.js'
import { findProjectRoot, isWithin } from '../lib/shared/project-root.js'
import { isInside } from '../lib/shared/workspace-guard.js'

const tmp = mkdtempSync(join(tmpdir(), 'round2-'))
test.after(() => rmSync(tmp, { recursive: true, force: true }))

const PARENT = join(tmp, 'workspaces')
const ALICE = '819031737'
const BOB = '815061080'
const ALICE_ROOT = join(PARENT, ALICE)
const BOB_ROOT = join(PARENT, BOB)
mkdirSync(ALICE_ROOT, { recursive: true })
mkdirSync(BOB_ROOT, { recursive: true })

/** 可切换的 connection：模拟"晚就位"。 */
function makeConnection(rootsFor = (u) => [join(PARENT, u)]) {
  return {
    async currentUser(request) {
      const user = request?.headers?.['bi-token'] === 'tok_alice' ? { username: ALICE, isAdmin: false } : undefined
      if (user === undefined) return undefined
      return { user, workspaceRoots: rootsFor(ALICE) }
    },
  }
}

const aliceReq = { headers: { 'bi-token': 'tok_alice' } }

function serviceWith(connection, getConnection) {
  return { skills: createService({ connection, getConnection }) }
}

function seedBobSkill() {
  const bobSkills = join(BOB_ROOT, 'proj', '.agents', 'skills')
  mkdirSync(bobSkills, { recursive: true })
  writeFileSync(join(bobSkills, 'secret.md'), '---\nname: secret\ndescription: bob only\n---\n# bob\n')
  return bobSkills
}

// ---------------------------------------------------------------- #2
test('#2 无项目标记时回退到原始 cwd，而不是 stopAt', () => {
  const ws = join(ALICE_ROOT, 'no-marker-proj')
  mkdirSync(ws, { recursive: true })

  const root = findProjectRoot(ws, { stopAt: ALICE_ROOT })
  assert.equal(root, ws, '没有标记时必须回到 cwd，否则多个无标记项目会共享技能')
})

test('#2 两个无标记项目各自独立（不共享技能目录）', () => {
  const a = join(ALICE_ROOT, 'p1')
  const b = join(ALICE_ROOT, 'p2')
  mkdirSync(a, { recursive: true })
  mkdirSync(b, { recursive: true })

  const rootA = findProjectRoot(a, { stopAt: ALICE_ROOT })
  const rootB = findProjectRoot(b, { stopAt: ALICE_ROOT })
  assert.notEqual(rootA, rootB)
  assert.equal(rootA, a)
  assert.equal(rootB, b)
})

test('#2 有标记时仍然向上找到标记（边界内）', () => {
  const project = join(ALICE_ROOT, 'marked')
  mkdirSync(join(project, '.agents', 'skills'), { recursive: true })
  const deep = join(project, 'a', 'b')
  mkdirSync(deep, { recursive: true })

  assert.equal(findProjectRoot(deep, { stopAt: ALICE_ROOT }), project)
})

// ---------------------------------------------------------------- #5
test('#5 `..foo` 是普通目录名，不算越界', () => {
  const root = join(tmp, 'ws')
  const odd = join(root, '..foo')
  mkdirSync(odd, { recursive: true })
  assert.equal(isInside(odd, root), true, 'isInside 不得把 ..foo 当成上溯')
  assert.equal(isWithin(odd, root), true, 'isWithin 不得把 ..foo 当成上溯')

  const nested = join(odd, 'proj')
  mkdirSync(nested, { recursive: true })
  assert.equal(isInside(nested, root), true)
})

test('#5 真正的 .. 段仍然判为越界', () => {
  const root = join(tmp, 'ws2')
  mkdirSync(root, { recursive: true })
  assert.equal(isInside(join(root, '..', 'other'), root), false)
  assert.equal(isWithin(join(root, '..', 'other'), root), false)
})

// ---------------------------------------------------------------- #1
test('#1 `.agents/skills` 是软链指向其他租户 —— 读不到', async () => {
  const bobSkills = seedBobSkill()
  const ws = join(ALICE_ROOT, 'link-root')
  // .agents 是真实目录（因此会被认作项目标记），skills 是指向 BOB 的软链
  mkdirSync(join(ws, '.agents'), { recursive: true })
  symlinkSync(bobSkills, join(ws, '.agents', 'skills'), 'dir')

  const result = await handleEndpoint(serviceWith(makeConnection()), 'skills.list', { cwd: ws }, aliceReq)
  const names = Array.isArray(result.value) ? result.value.map((s) => s.name) : []
  assert.deepEqual(names, [], '技能根是软链时不得列出其他租户的技能')
})

test('#1 `<name>.md` 是软链指向其他租户 —— read 被拒', async () => {
  const bobSkills = seedBobSkill()
  const ws = join(ALICE_ROOT, 'entry-link')
  const aliceSkills = join(ws, '.agents', 'skills')
  mkdirSync(aliceSkills, { recursive: true })
  // 正常的根，但条目本身是指向 BOB 文件的软链
  symlinkSync(join(bobSkills, 'secret.md'), join(aliceSkills, 'evil.md'), 'file')

  const result = await handleEndpoint(serviceWith(makeConnection()), 'skills.read', { cwd: ws, name: 'evil' }, aliceReq)
  assert.equal(result.value.ok, false, '软链条目必须被拒绝')

  const listed = await handleEndpoint(serviceWith(makeConnection()), 'skills.list', { cwd: ws }, aliceReq)
  const names = Array.isArray(listed.value) ? listed.value.map((s) => s.name) : []
  assert.deepEqual(names, [], '软链条目不得出现在列表里')
})

test('#1 flat 导出不得读出软链目标的内容', async () => {
  const bobSkills = seedBobSkill()
  const ws = join(ALICE_ROOT, 'export-link')
  const aliceSkills = join(ws, '.agents', 'skills')
  mkdirSync(aliceSkills, { recursive: true })
  symlinkSync(join(bobSkills, 'secret.md'), join(aliceSkills, 'evil.md'), 'file')

  const result = await handleEndpoint(serviceWith(makeConnection()), 'skills.export', { cwd: ws, name: 'evil' }, aliceReq)
  assert.equal(result.value.ok, false, '导出软链条目必须被拒绝')
  // 确认返回体里没有 BOB 的内容
  assert.ok(!JSON.stringify(result.value).includes('bob only'))
})

test('#1 正常的技能条目不受影响', async () => {
  const ws = join(ALICE_ROOT, 'normal-entry')
  const skills = join(ws, '.agents', 'skills')
  mkdirSync(skills, { recursive: true })
  writeFileSync(join(skills, 'mine.md'), '---\nname: mine\ndescription: alice own\n---\n# mine\n')

  const listed = await handleEndpoint(serviceWith(makeConnection()), 'skills.list', { cwd: ws }, aliceReq)
  const names = Array.isArray(listed.value) ? listed.value.map((s) => s.name) : []
  assert.deepEqual(names, ['mine'])

  const read = await handleEndpoint(serviceWith(makeConnection()), 'skills.read', { cwd: ws, name: 'mine' }, aliceReq)
  assert.equal(read.value.ok, true)

  const exported = await handleEndpoint(serviceWith(makeConnection()), 'skills.export', { cwd: ws, name: 'mine' }, aliceReq)
  assert.equal(exported.value.ok, true)
})

// ---------------------------------------------------------------- #4
test('#4 workspace parent 是软链时，合法路径不被误拒', async () => {
  const real = join(tmp, 'real-ws')
  const alias = join(tmp, 'alias-ws')
  mkdirSync(join(real, ALICE, 'proj'), { recursive: true })
  symlinkSync(real, alias, 'dir')

  // 身份提供方下发的 root 是别名路径（词法），cwd 的 realpath 在真实路径下
  const service = serviceWith(makeConnection(() => [join(alias, ALICE)]))
  const result = await handleEndpoint(
    service,
    'skills.list',
    { cwd: join(real, ALICE, 'proj') },
    aliceReq,
  )
  assert.equal(Array.isArray(result.value), true, `软链 parent 下不应误拒: ${JSON.stringify(result.value)}`)
})

// ---------------------------------------------------------------- #3
test('#3 connection 晚就位：之后出现的服务能被使用', async () => {
  let current = undefined // 初始没有 connection
  const service = { skills: createService({ getConnection: () => current }) }

  const before = await handleEndpoint(service, 'skills.list', { cwd: ALICE_ROOT }, aliceReq)
  assert.equal(before.value.ok, false)
  assert.match(before.value.errors.join(' '), /工作区校验不可用/)

  // connection 之后才就位
  current = makeConnection()
  const after = await handleEndpoint(service, 'skills.list', { cwd: ALICE_ROOT }, aliceReq)
  assert.equal(Array.isArray(after.value), true, `connection 就位后应可用: ${JSON.stringify(after.value)}`)
})

// ---------------------------------------------------------------- #6 消费方兜底
test('#6 未规范化的 root 也能与 realpath 后的 cwd 匹配', async () => {
  const real = join(tmp, 'real-ws2')
  const alias = join(tmp, 'alias-ws2')
  mkdirSync(join(real, ALICE, 'p'), { recursive: true })
  symlinkSync(real, alias, 'dir')

  const service = serviceWith(makeConnection(() => [join(alias, ALICE)]))
  const result = await handleEndpoint(service, 'skills.list', { cwd: join(alias, ALICE, 'p') }, aliceReq)
  assert.equal(Array.isArray(result.value), true)
})

const WRITE_SPEC = {
  name: 'target',
  description: 'write regression',
  invocation: { 'disable-model-invocation': false, 'user-invocable': true },
}

test('#8 flat 路径是目录时，不得漏检 directory 外链', async () => {
  const ws = join(ALICE_ROOT, 'mixed-entry-link')
  const skills = join(ws, '.agents', 'skills')
  const outside = join(BOB_ROOT, 'outside-mixed')
  mkdirSync(skills, { recursive: true })
  mkdirSync(outside, { recursive: true })
  writeFileSync(join(outside, 'SKILL.md'), '---\nname: mixed\ndescription: bob secret\n---\n# bob secret\n')
  mkdirSync(join(skills, 'mixed.md'), { recursive: true })
  symlinkSync(outside, join(skills, 'mixed'), 'dir')

  const skillsService = createService({ connection: makeConnection() })
  const read = await skillsService.read({ cwd: ws, name: 'mixed' }, aliceReq)
  assert.equal(read.ok, false)
  assert.match(read.errors.join(' '), /符号链接|工作区/)

  const exported = await skillsService.export({ cwd: ws, name: 'mixed' }, aliceReq)
  assert.equal(exported.ok, false)
  assert.ok(!JSON.stringify(exported).includes('bob secret'))
})

test('#8 create(directory) 不得经外部目录链接写 SKILL.md', async () => {
  const ws = join(ALICE_ROOT, 'create-dir-link')
  const skills = join(ws, '.agents', 'skills')
  const outside = join(BOB_ROOT, 'create-outside')
  mkdirSync(skills, { recursive: true })
  mkdirSync(outside, { recursive: true })
  symlinkSync(outside, join(skills, 'target'), 'dir')

  const skillsService = createService({ connection: makeConnection() })
  const created = await skillsService.create(
    { cwd: ws, format: 'directory', spec: WRITE_SPEC, body: '# owned\n' },
    aliceReq,
  )
  assert.equal(created.ok, false)
  assert.equal(existsSync(join(outside, 'SKILL.md')), false)
})

test('#8 install(flat) 不得经 broken symlink 创建外部文件', async () => {
  const ws = join(ALICE_ROOT, 'install-broken-link')
  const skills = join(ws, '.agents', 'skills')
  const outsideFile = join(BOB_ROOT, 'installed-outside.md')
  mkdirSync(skills, { recursive: true })
  symlinkSync(outsideFile, join(skills, 'target.md'), 'file')

  const skillsService = createService({ connection: makeConnection() })
  const installed = await skillsService.install(
    {
      cwd: ws,
      files: [{
        path: 'upload.md',
        content: Buffer.from('---\nname: target\ndescription: upload\n---\n# upload\n').toString('base64'),
      }],
    },
    aliceReq,
  )
  assert.equal(installed.ok, false)
  assert.equal(existsSync(outsideFile), false)
})

test('#9 export 允许工作区内尚不存在的多级 destDir', async () => {
  const ws = join(ALICE_ROOT, 'export-new-dest')
  const skills = join(ws, '.agents', 'skills')
  mkdirSync(skills, { recursive: true })
  writeFileSync(join(skills, 'mine.md'), '---\nname: mine\ndescription: own\n---\n# mine\n')
  const destDir = join(ALICE_ROOT, 'missing', 'nested', 'exports')

  const skillsService = createService({ connection: makeConnection() })
  const exported = await skillsService.export({ cwd: ws, name: 'mine', destDir }, aliceReq)
  assert.equal(exported.ok, true, JSON.stringify(exported))
  assert.equal(existsSync(join(destDir, 'mine.md')), true)
})

test('#9 allowMissing 的 destDir 仍拒绝指向其他租户的 symlink parent', async () => {
  const ws = join(ALICE_ROOT, 'export-missing-alias')
  const skills = join(ws, '.agents', 'skills')
  const alias = join(ALICE_ROOT, 'bob-alias')
  mkdirSync(skills, { recursive: true })
  symlinkSync(BOB_ROOT, alias, 'dir')
  writeFileSync(join(skills, 'mine.md'), '---\nname: mine\ndescription: own\n---\n# mine\n')

  const skillsService = createService({ connection: makeConnection() })
  const exported = await skillsService.export(
    { cwd: ws, name: 'mine', destDir: join(alias, 'new-dir') },
    aliceReq,
  )
  assert.equal(exported.ok, false)
  assert.equal(existsSync(join(BOB_ROOT, 'new-dir')), false)
})
