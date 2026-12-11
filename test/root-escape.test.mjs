/**
 * 回归：`cwd` 合法，但**派生出的技能根**越界。
 *
 * 这两个场景曾经真实存在（见 git 历史里的 PoC），根因是"校验对象 ≠ 操作
 * 对象"：`guardPath(cwd)` 校验了 cwd，但真正读写的是
 * `projectSkillsDir(findProjectRoot(cwd))`，而那次派生没有再校验。
 *
 *   A. 软链冒充项目标记 —— `.agents` 是指向他人目录的软链时，
 *      `findProjectRoot` 会把它当作项目根。
 *   B. 共享祖先带项目标记 —— cwd 无标记，但 `workspaceParent` 本身带标记，
 *      技能根落到所有租户共享的位置（写入即跨租户代码注入）。
 *
 * 现在的防线：
 *   1. `hasProjectMarker` 用 lstat，软链不算标记；
 *   2. `findProjectRoot` 接受 `stopAt`，不越过调用者自己的树；
 *   3. `authorize` 对派生根再做一次归属校验兜底。
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createService } from '../lib/skills/manager.js'
import { handleEndpoint } from '../lib/remote.js'
import { findProjectRoot, isWithin } from '../lib/shared/project-root.js'

const tmp = mkdtempSync(join(tmpdir(), 'root-escape-'))
test.after(() => rmSync(tmp, { recursive: true, force: true }))

const PARENT = join(tmp, 'workspaces')
const ALICE = '819031737'
const BOB = '815061080'
const ALICE_ROOT = join(PARENT, ALICE)
const BOB_ROOT = join(PARENT, BOB)
mkdirSync(ALICE_ROOT, { recursive: true })
mkdirSync(BOB_ROOT, { recursive: true })

function makeService() {
  return {
    skills: createService({
      connection: {
        async currentUser(request) {
          const user = request?.headers?.['bi-token'] === 'tok_alice' ? { username: ALICE, isAdmin: false } : undefined
          if (user === undefined) return undefined
          return { user, workspaceRoots: [ALICE_ROOT] }
        },
      },
    }),
  }
}

const aliceReq = { headers: { 'bi-token': 'tok_alice' } }

/** 造一个他人租户的项目，含一个可读的技能。 */
function seedBobProject() {
  const bobProj = join(BOB_ROOT, 'bobproj')
  mkdirSync(join(bobProj, '.agents', 'skills'), { recursive: true })
  writeFileSync(
    join(bobProj, '.agents', 'skills', 'secret.md'),
    '---\nname: secret\ndescription: bob only\n---\n# bob\n',
  )
  return bobProj
}

test('findProjectRoot：软链不算项目标记', () => {
  const bobProj = seedBobProject()
  const ws = join(ALICE_ROOT, 'symlink-marker')
  mkdirSync(ws, { recursive: true })
  // 租户在自己项目里放一个指向他人 .agents 的软链
  symlinkSync(join(bobProj, '.agents'), join(ws, '.agents'), 'dir')

  const root = findProjectRoot(ws, { stopAt: ALICE_ROOT })
  // 软链不算标记 → 继续上溯 → 到边界仍未命中 → 回退到原始 cwd。
  // 关键点是它**没有**被软链带到 BOB 的目录。
  assert.equal(root, ws, '软链不该被当成项目标记')
  assert.equal(isWithin(root, ALICE_ROOT), true)
})

test('findProjectRoot：不越过 stopAt（共享祖先的标记不可见）', () => {
  // 共享父目录带项目标记
  mkdirSync(join(PARENT, '.agents', 'skills'), { recursive: true })
  writeFileSync(join(PARENT, '.agents', 'skills', 'global.md'), '---\nname: global\ndescription: shared\n---\n# shared\n')

  const ws = join(ALICE_ROOT, 'nomarker')
  mkdirSync(ws, { recursive: true })

  const root = findProjectRoot(ws, { stopAt: ALICE_ROOT })
  // 不越过租户根；未命中标记则回退到 cwd（而不是共享父目录）。
  assert.equal(root, ws, '上溯不得越过租户根')
  assert.equal(isWithin(root, ALICE_ROOT), true)
})

test('findProjectRoot：cwd 在 stopAt 之外时抛错，而不是回退', () => {
  const outside = join(BOB_ROOT, 'bobproj')
  assert.throws(() => findProjectRoot(outside, { stopAt: ALICE_ROOT }), /outside the allowed workspace/)
})

test('A：cwd 合法但 .agents 是指向他人目录的软链 —— 读取被拒绝', async () => {
  const bobProj = seedBobProject()
  const ws = join(ALICE_ROOT, 'proj-a')
  mkdirSync(ws, { recursive: true })
  symlinkSync(join(bobProj, '.agents'), join(ws, '.agents'), 'dir')

  const result = await handleEndpoint(makeService(), 'skills.list', { cwd: ws }, aliceReq)
  // 技能根不再解析到 BOB 的目录：list 返回空（自己的 .agents 被当作非标记）
  const names = Array.isArray(result.value) ? result.value.map((s) => s.name) : []
  assert.deepEqual(names, [], '不得读到其他租户的技能')
})

test('B：共享祖先带项目标记 —— 读取不到共享技能', async () => {
  mkdirSync(join(PARENT, '.agents', 'skills'), { recursive: true })
  writeFileSync(join(PARENT, '.agents', 'skills', 'global.md'), '---\nname: global\ndescription: shared\n---\n# shared\n')

  const ws = join(ALICE_ROOT, 'proj-b')
  mkdirSync(ws, { recursive: true })

  const result = await handleEndpoint(makeService(), 'skills.list', { cwd: ws }, aliceReq)
  const names = Array.isArray(result.value) ? result.value.map((s) => s.name) : []
  assert.deepEqual(names, [], '不得读到共享目录里的技能')
})

test('B2：写操作落在自己的树内，绝不写进共享目录', async () => {
  const ws = join(ALICE_ROOT, 'proj-b2')
  mkdirSync(ws, { recursive: true })

  const result = await handleEndpoint(
    makeService(),
    'skills.create',
    {
      cwd: ws,
      format: 'flat',
      spec: {
        name: 'injected',
        description: 'written by alice',
        invocation: { 'disable-model-invocation': false, 'user-invocable': true },
      },
      body: '# injected\n',
    },
    aliceReq,
  )
  assert.equal(result.value.ok, true)

  // 关键断言：文件不在共享目录，而在 ALICE 自己的树内。
  // 无标记项目回退到 cwd，所以落在 ws 之下。
  assert.equal(existsSync(join(PARENT, '.agents', 'skills', 'injected.md')), false, '不得写入共享目录')
  assert.equal(result.value.path.startsWith(ALICE_ROOT), true, '必须写在自己树内')
  assert.equal(existsSync(result.value.path), true)
})

test('自己项目里的正常 .agents 仍然生效（没有误伤正常场景）', async () => {
  const ws = join(ALICE_ROOT, 'normal')
  mkdirSync(join(ws, '.agents', 'skills'), { recursive: true })
  writeFileSync(join(ws, '.agents', 'skills', 'mine.md'), '---\nname: mine\ndescription: alice own\n---\n# mine\n')

  const result = await handleEndpoint(makeService(), 'skills.list', { cwd: ws }, aliceReq)
  const names = Array.isArray(result.value) ? result.value.map((s) => s.name) : []
  assert.deepEqual(names, ['mine'], '自己项目里的技能必须正常列出')
})

test('子目录里放 .agents 时，项目根向上找到父项目（边界内正常上溯）', async () => {
  const project = join(ALICE_ROOT, 'withroot')
  mkdirSync(join(project, '.agents', 'skills'), { recursive: true })
  writeFileSync(join(project, '.agents', 'skills', 'top.md'), '---\nname: top\ndescription: project level\n---\n# top\n')
  const sub = join(project, 'src', 'deep')
  mkdirSync(sub, { recursive: true })

  const result = await handleEndpoint(makeService(), 'skills.list', { cwd: sub }, aliceReq)
  const names = Array.isArray(result.value) ? result.value.map((s) => s.name) : []
  assert.deepEqual(names, ['top'], 'stopAt 之内仍应正常上溯到项目根')
})
