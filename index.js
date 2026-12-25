// dsh-workday-todos — host half: durable workday todo store, agent tools and
// the Web GUI's same-origin JSON routes.
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  TodoError,
  TodoStore,
  computeStats,
  dshHomeDir,
  localDateString,
  normalizeDate,
  sortItems,
} from './lib/store.js'
import { formatAdded, formatCarried, formatItem, formatQuery, formatReordered, formatRestored, formatSettings, formatStats, formatUpdated, weekdayOf } from './lib/format.js'
import { traceLine } from './lib/journal.js'
import { generateSummaryDraft, generateWeeklyReport } from './lib/summary.js'
import { weekStartOf } from './lib/report.js'

export const name = 'workday-todos'

const LINK_SCHEMA = {
  type: 'object',
  properties: {
    label: { type: 'string', description: '链接显示名称，例如“设计稿”“需求文档”“PR”' },
    url: { type: 'string', description: '链接地址' },
  },
  required: ['url'],
}

const TEXT_OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
}

function cleanText(value) {
  if (value === undefined || value === null) return undefined
  const s = String(value).trim()
  return s ? s : undefined
}

function cleanTitleForMatch(value) {
  const s = cleanText(value)
  return s ? s.replace(/\s+/g, ' ').replace(/[。.]+$/u, '').trim().toLowerCase() : ''
}

function sessionWorkspace(exec, workingDirectory) {
  try {
    const session = exec?.agent?.session
    if (session && workingDirectory) {
      const dir = workingDirectory.get(session)
      if (typeof dir === 'string' && dir.trim()) return dir
    }
  } catch {
    // session without a workspace — nothing to detect
  }
  return null
}

/** Detect the current workspace's project name and git branch. */
function detectGit(exec, workingDirectory) {
  const ws = sessionWorkspace(exec, workingDirectory)
  if (!ws) return null
  const result = { workspace: ws, project: path.basename(ws), branch: undefined }
  const opts = { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
  try {
    const out = execFileSync('git', ['-C', ws, 'rev-parse', '--abbrev-ref', 'HEAD', '--show-toplevel'], opts)
    const lines = String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    const branch = lines[0]
    const top = lines[lines.length - 1]
    if (top && path.isAbsolute(top)) {
      result.project = path.basename(top)
      result.workspace = top
    }
    if (branch && branch !== 'HEAD') {
      result.branch = branch
    } else {
      const sha = String(execFileSync('git', ['-C', ws, 'rev-parse', '--short', 'HEAD'], opts)).trim()
      if (sha) result.branch = `detached@${sha}`
    }
  } catch {
    // not a git repository (or git is unavailable): keep the workspace basename
  }
  return result
}

function enrichAdd(args, exec, workingDirectory) {
  const input = { ...(args && typeof args === 'object' ? args : {}) }
  const git = detectGit(exec, workingDirectory)
  if (git) {
    if (!cleanText(input.project)) input.project = git.project
    if (!cleanText(input.branch) && git.branch) input.branch = git.branch
    if (!cleanText(input.workspace)) input.workspace = git.workspace
  }
  if (input.items && typeof input.items === 'object' && !Array.isArray(input.items)) input.items = [input.items]
  return input
}

/**
 * Dynamic assistant context: today's todos (with ids) so the model can update
 * an existing item instead of creating duplicates, plus overdue hints.
 */
function buildTodayContext(store) {
  try {
    store.refresh()
    // The user turned off automatic injection: still leave a stable, tiny hint so
    // the assistant knows to pull today's list on demand when todos come up.
    if (!store.getSettings().autoInject) {
      return '【工作日待办】自动注入已关闭；用户提到待办、进展、完成度或需要查看待办时，请先用 todo_query / todo_day 查询后再回答或更新。'
    }
    const now = store.now()
    const today = localDateString(now)
    const sortMode = store.getSettings().sortMode
    const items = sortItems(store.data.items.filter((it) => it.date === today), sortMode)
    const stats = computeStats(items)
    const overdue = sortItems(store.data.items.filter((it) => it.date < today && it.status !== 'done'), sortMode)
    const label = { done: '已完成', doing: '进行中', todo: '待办' }
    const lines = []
    lines.push(`【工作日待办】今天 ${today} ${weekdayOf(today)}：今日共 ${stats.total} 项（已完成 ${stats.done} / 进行中 ${stats.doing} / 待办 ${stats.todo}，平均进度 ${stats.progress}%）`)
    if (items.length) {
      for (const it of items) {
        const bits = [`id: ${it.id}`, `${label[it.status] ?? it.status} ${it.progress}%`]
        if (it.pinned === true) bits.push('已置顶')
        if (it.priority === 'high') bits.push('优先级高')
        if (it.project) bits.push(`项目: ${it.project}`)
        if (it.branch) bits.push(`分支: ${it.branch}`)
        if (it.fixDue) bits.push(`修复时间: ${it.fixDue}${it.status !== 'done' && it.fixDue < today ? '（已逾期）' : ''}`)
        if (it.fixStrategy) bits.push(`修复策略: ${it.fixStrategy.split('\n').join(' / ')}`)
        if (it.carriedFrom) bits.push(`顺延自 ${it.carriedFrom}`)
        lines.push(`- 「${it.title}」 ${bits.join(' ｜ ')}`)
      }
    } else {
      lines.push('- （今天还没有待办事项）')
    }
    if (overdue.length) {
      lines.push(`此前未完成（逾期 ${overdue.length} 项，用户要求时可一键结转到今天）：`)
      for (const it of overdue.slice(0, 15)) {
        lines.push(`- 「${it.title}」 id: ${it.id} ｜ 原日期 ${it.date} ｜ ${label[it.status] ?? it.status} ${it.progress}%`)
      }
      if (overdue.length > 15) lines.push(`- …另有 ${overdue.length - 15} 项（可用 todo_day 查看）`)
    }
    lines.push('使用提示：用户提到某事项的进展/完成/延期时，先在本清单核对是否有对应事项；有则用 todo_update（按 id）更新进度、状态或备注，不要用 todo_add 重复新建。Bug 的修复策略是提前记录的高层修复步骤（如“先调研 / 在 unknown 落地代码 / 再分别改对应提示词”），用 todo_update 的 fixStrategy 整体更新（每行一步），不是修复过程的详细流水账。todo_carry_over 可把逾期未完成事项结转到今天。已删除的事项在回收站，可用 todo_restore 恢复。每日工作总结可用 todo_day_summary 查看/保存（传 draft:true 可基于当日留痕生成初稿）。')
    return lines.join('\n')
  } catch {
    return ''
  }
}

function buildTools(deps) {
  const { getStore, getWorkingDirectory, generateSummaryDraft: draftWithModel, generateWeeklyReport: draftWeeklyWithModel } = deps

  const addTool = {
    name: 'todo_add',
    description:
      '记录工作日待办事项或汇报工作进展。当用户用自然语言提到今天（或某天）做了什么、要做什么、某事项完成了多少（例如“登录 bug 修到 60%”“下午写接口文档”“登录页完成了”）、相关文档链接或分支时，调用本工具。' +
      '可一次记录多个事项（items）。每个事项会保存日期、状态、完成度、优先级、项目、Git 分支、文档/PR 链接、标签和进度历史。' +
      'project 与 branch 默认从当前会话工作区自动探测（无需向用户追问分支）；用户明确说了分支或项目时以用户为准。' +
      'pinned=true 可把事项置顶（置顶事项固定显示在当天列表最前）。' +
      '同一日期下标题相同的待办会合并更新而不是重复新增。返回每个事项的 id，后续更新、查询会用到。' +
      '记录 Bug 时：标题写简要情况，链接放入 links（label 为“Bug 链接”），标签加 "bug"，不需要填写进度、详情或分支；用户提到预计修复时间时填入 fixDue（YYYY-MM-DD，只填日期）。用户口述对 Bug 的修复策略（提前记录的修复思路/步骤，如“1. 先调研 2. 在 unknown 落地代码 3. 再分别改对应提示词”）时，用 fixStrategy 记录（一行一步，也接受单行编号文本，会自动拆成步骤）；修复策略是高层步骤计划，不是修复过程的详细记录，后续可用 todo_update 整体修改。' +
      '注意：如果用户是在汇报已有事项的进展/完成情况，请优先按今日待办上下文里的 id 用 todo_update 更新已有事项，不要用 todo_add 重复新建；若自动注入已关闭或不确定是否已有事项，先 todo_query 核对，避免重复新建；只有确实的新事项才用本工具。',
    parameters: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: '事项所属日期，YYYY-MM-DD；也支持 today / yesterday / tomorrow（今天/昨天/明天）。默认今天。用户说“昨天完成了……”时传 yesterday。',
        },
        items: {
          type: 'array',
          description: '要记录的待办事项列表（每项至少包含 title）',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '简洁的事项标题，一句话概括（如“修复登录页 token 过期跳转失败”）' },
              detail: { type: 'string', description: '详细描述、验收标准或补充说明' },
              status: { type: 'string', enum: ['todo', 'doing', 'done'], description: '状态：todo 待办 / doing 进行中 / done 已完成' },
              progress: { type: 'number', description: '完成度 0-100。100 自动视为 done，1-99 自动视为 doing，0 视为 todo；只说状态不说进度时可省略' },
              priority: { type: 'string', enum: ['high', 'medium', 'low'], description: '优先级：high 高 / medium 中 / low 低。默认 medium' },
              pinned: { type: 'boolean', description: '是否置顶（置顶事项固定显示在当天列表最前）' },
              fixDue: { type: 'string', description: '预计修复日期（Bug 单，选填，YYYY-MM-DD，只填日期）；普通事项可作为计划完成日期' },
              fixStrategy: { type: 'string', description: '修复策略（Bug 单，选填）：提前记录的修复思路与步骤，一行一步，如“1. 先调研\\n2. 在 unknown 落地代码\\n3. 再分别改对应提示词”；也接受单行编号文本（自动拆成步骤）；不是修复过程的详细记录，可随时用 todo_update 整体修改' },
              project: { type: 'string', description: '项目名，默认取当前工作区/仓库目录名' },
              branch: { type: 'string', description: 'Git 分支名，默认自动探测当前工作区分支' },
              links: {
                type: 'array',
                description: '与该事项相关的文档、设计稿、需求、PR 等链接；Bug 链接也放这里（label 用“Bug 链接”）',
                items: LINK_SCHEMA,
              },
              tags: { type: 'array', items: { type: 'string' }, description: '标签，例如 ["bug","前端"]' },
              note: { type: 'string', description: '本次进展说明，会写入进度历史；同日同名事项已存在时作为合并更新说明' },
            },
            required: ['title'],
          },
        },
        project: { type: 'string', description: '默认项目名（items 中未单独指定时使用），默认自动取当前工作区目录名' },
        branch: { type: 'string', description: '默认 Git 分支（items 中未单独指定时使用），默认自动探测当前工作区分支' },
      },
      required: ['items'],
    },
    output: TEXT_OUTPUT,
    execute: async (args, exec) => {
      const store = getStore()
      store.refresh()
      const input = enrichAdd(args, exec, getWorkingDirectory())
      const result = store.addItems(input)
      return formatAdded(result.date, result.results, localDateString(store.now()))
    },
  }

  const updateTool = {
    name: 'todo_update',
    description:
      '更新已记录的工作待办事项：推进完成度或改变状态（例如“完成了”“到 80% 了”“先不做了”）、置顶/取消置顶（pinned: true/false）、补充详情、文档链接、分支、标签、修复时间，或追加一条进度说明。' +
      '修复策略：用户口述/修改某个 Bug 的修复策略（提前记录的高层修复步骤，如“先调研”“在 unknown 落地代码”“再分别改对应提示词”）时，用 fixStrategy 整体覆盖（一行一步，也接受单行编号文本；空字符串清空）。这是预先记录的修复思路，不是修复过程中的详细流水账。' +
      '用 id 精确定位事项（id 来自 todo_add / todo_query / todo_day 的输出）；若没有 id，可传 date + title 精确匹配。' +
      '每次进度或状态变化都会自动写入进度历史；note 会作为本次变化说明一并保存。只传需要修改的字段即可。' +
      '记录进展前如不确定是否已有事项，先 todo_query 核对，避免重复新建或更新错事项。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '事项 id，例如 t_xxx。与 date + title 二选一' },
        date: { type: 'string', description: '未提供 id 时，配合 title 定位事项的日期（YYYY-MM-DD 或 today/yesterday/tomorrow），默认今天' },
        title: { type: 'string', description: '未提供 id 时用于匹配事项的标题；提供 id 时表示重命名' },
        detail: { type: 'string', description: '新的详情描述（覆盖原值）' },
        status: { type: 'string', enum: ['todo', 'doing', 'done'], description: '新状态；done 会把进度置为 100，todo 置为 0' },
        progress: { type: 'number', description: '新的完成度 0-100；100 自动变为 done，1-99 为 doing，0 为 todo' },
        priority: { type: 'string', enum: ['high', 'medium', 'low'], description: '优先级' },
        pinned: { type: 'boolean', description: '是否置顶：true 置顶（固定在当天列表最前），false 取消置顶' },
        fixStrategy: { type: 'string', description: '修复策略（Bug 单，整体覆盖）：提前记录的修复步骤，一行一步，例如“1. 先调研\\n2. 在 unknown 落地代码\\n3. 再分别改对应提示词”；也接受单行编号文本（自动拆成步骤）；传空字符串清空。不是修复过程的详细记录' },
        fixDue: { type: 'string', description: '预计修复日期（YYYY-MM-DD，只填日期；普通事项为计划完成日期；传空字符串可清空）' },
        project: { type: 'string', description: '项目名' },
        branch: { type: 'string', description: 'Git 分支名' },
        note: { type: 'string', description: '本次进度/状态变更的说明，例如“接口联调完成，等待测试”' },
        addLinks: { type: 'array', items: LINK_SCHEMA, description: '追加文档/PR 等链接（按 url 去重）' },
        addTags: { type: 'array', items: { type: 'string' }, description: '追加标签' },
        removeTags: { type: 'array', items: { type: 'string' }, description: '移除标签' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      let id = cleanText(a.id)
      const patch = {}
      for (const k of ['detail', 'priority', 'pinned', 'fixStrategy', 'fixDue', 'project', 'branch', 'workspace', 'status', 'progress', 'note', 'addLinks', 'addTags', 'removeTags', 'setLinks', 'setTags']) {
        if (a[k] !== undefined) patch[k] = a[k]
      }
      if (a.links !== undefined) patch.addLinks = a.links
      if (a.tags !== undefined) patch.addTags = a.tags
      if (!id) {
        const title = cleanText(a.title)
        if (!title) throw new TodoError('需要提供 id；或者同时提供 date 与 title 来定位事项（可先用 todo_query 查询 id）')
        const today = localDateString(store.now())
        const date = normalizeDate(a.date, today)
        const wanted = title.replace(/[。.]+$/u, '').toLowerCase()
        const found = store.data.items.find((it) => it.date === date && it.title.toLowerCase() === wanted)
        if (!found) throw new TodoError(`未找到 ${date} 标题为 "${title}" 的待办事项，请先用 todo_query 查询后使用 id 更新`)
        id = found.id
      } else if (a.title !== undefined) {
        patch.title = a.title
      }
      if (!Object.keys(patch).length) throw new TodoError('没有提供需要更新的字段（status / progress / note / detail / links / branch 等）')
      const item = store.updateItem(id, patch)
      return formatUpdated(item, localDateString(store.now()))
    },
  }

  const queryTool = {
    name: 'todo_query',
    description:
      '查询已记录的工作待办事项，返回每项的状态、完成度、项目、Git 分支、文档链接、标签和完整进度历史。' +
      '用户问“今天有哪些待办”“这周做了什么”“xx 事项进展如何”“查一下某项目的待办”时调用。' +
      '不传日期默认查询今天；查询某一天用 date；查询一段日期用 from / to；可按状态、关键词或项目过滤。',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '查询某一天（YYYY-MM-DD 或 today/yesterday/tomorrow），默认今天' },
        from: { type: 'string', description: '日期范围起始（含），YYYY-MM-DD；与 to 搭配' },
        to: { type: 'string', description: '日期范围结束（含），YYYY-MM-DD' },
        status: { type: 'string', enum: ['todo', 'doing', 'done'], description: '只返回指定状态的事项' },
        keyword: { type: 'string', description: '关键词，匹配标题、详情、项目、分支、标签、链接' },
        project: { type: 'string', description: '只返回指定项目的事项' },
        format: { type: 'string', enum: ['text', 'json'], description: '输出格式，默认 text（适合直接阅读）；json 返回结构化数据' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const result = store.query({ date: a.date, from: a.from, to: a.to, status: a.status, keyword: a.keyword, project: a.project })
      if (a.format === 'json') return JSON.stringify(result, null, 2)
      return formatQuery(result)
    },
  }

  const dayTool = {
    name: 'todo_day',
    description:
      '查看某一天的工作待办总览：当日统计（事项总数、已完成、进行中、待办、平均完成度）、当日备注、每日工作总结、当日留痕（当天所有事项的进度记录）、全部事项（含项目/分支/链接/修复策略/进度历史），以及此前尚未完成的遗留事项。' +
      '用户问“今天的工作总结”“写一份日报”“昨天还有什么没做完”时调用。日期默认今天。',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '日期，YYYY-MM-DD 或 today/yesterday/tomorrow，默认今天' },
        format: { type: 'string', enum: ['text', 'json'], description: '输出格式，默认 text' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const today = localDateString(store.now())
      const date = normalizeDate(a.date, today)
      const result = store.query({ date })
      const overdue = sortItems(store.data.items.filter((it) => it.date < date && it.status !== 'done'), store.getSettings().sortMode)
      const payload = {
        date,
        today,
        stats: result.stats[date] ?? computeStats([]),
        note: result.notes[date] ?? '',
        summary: result.summaries[date] ?? '',
        traces: result.traces[date] ?? [],
        items: result.items,
        overdue,
      }
      if (a.format === 'json') return JSON.stringify(payload, null, 2)
      const lines = [`【工作日报】${date} ${weekdayOf(date)}${date === today ? '（今天）' : ''}`]
      lines.push(`统计：${formatStats(payload.stats)}`)
      if (payload.note) lines.push(`备注：${payload.note}`)
      if (payload.summary) {
        lines.push('每日工作总结：')
        for (const line of payload.summary.split(/\r?\n/)) {
          const trimmed = line.trim()
          if (trimmed) lines.push(`  ${trimmed}`)
        }
      }
      if (!result.items.length) lines.push('（当日没有待办事项）')
      result.items.forEach((it, i) => lines.push(formatItem(it, i + 1)))
      if (payload.traces.length) {
        lines.push('')
        lines.push(`── 当日留痕（${payload.traces.length} 条）`)
        for (const e of payload.traces) lines.push(`· ${traceLine(e)}`)
      }
      if (overdue.length) {
        lines.push('')
        lines.push(`── 此前尚未完成（${overdue.length} 项）`)
        overdue.slice(0, 50).forEach((it, i) => lines.push(formatItem(it, i + 1)))
      }
      return lines.join('\n')
    },
  }

  const summaryTool = {
    name: 'todo_day_summary',
    description:
      '查看、生成初稿或保存某天的每日工作总结。当日留痕会自动汇总当天所有事项的进度记录（包括已顺延到其他日期的事项）。' +
      '当用户说“帮我写今天的工作总结/日报”“今天做了什么”“记录一下今天的总结”时调用：可先传 draft:true 由模型根据当天待办与完成进度生成初稿（模型不可用时自动回退为规则初稿），结合用户口述完善后再传 summary 保存（summary 传空字符串表示清空）。日期默认今天。',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '日期，YYYY-MM-DD 或 today/yesterday/tomorrow，默认今天' },
        summary: { type: 'string', description: '要保存的每日工作总结文本；省略则只查看，传空字符串清空' },
        draft: { type: 'boolean', description: '为 true 时返回由模型根据当天待办、完成度和留痕生成的初稿（不保存；模型不可用时回退为规则初稿）' },
        format: { type: 'string', enum: ['text', 'json'], description: '输出格式，默认 text' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const today = localDateString(store.now())
      const date = normalizeDate(a.date, today)
      let draft = ''
      let draftWarning = ''
      if (a.draft === true) {
        const generated = typeof draftWithModel === 'function'
          ? await draftWithModel(date)
          : { text: store.draftSummary(date) }
        draft = generated.text
        draftWarning = generated.warning || ''
      }
      if (a.summary !== undefined && a.summary !== null) store.setSummary(date, a.summary)
      const result = store.query({ date })
      const summary = result.summaries[date] ?? ''
      const traces = result.traces[date] ?? []
      if (a.format === 'json') {
        return JSON.stringify({ date, summary, draft, ...(draftWarning ? { draftWarning } : {}), traces, stats: result.stats[date] ?? computeStats([]) }, null, 2)
      }
      const lines = [`【每日工作总结】${date} ${weekdayOf(date)}${date === today ? '（今天）' : ''}`]
      lines.push(summary ? `已保存的总结：\n${summary}` : '（尚未保存每日工作总结）')
      if (draft) {
        lines.push('', '根据当天待办与完成进度生成的初稿（修改后可通过 summary 参数保存）：', draft)
        if (draftWarning) lines.push(`（${draftWarning}）`)
      }
      if (traces.length) {
        lines.push('', `当日留痕（${traces.length} 条）：`)
        for (const e of traces) lines.push(`· ${traceLine(e)}`)
      }
      return lines.join('\n')
    },
  }

  const settingsTool = {
    name: 'todo_reminder_settings',
    description:
      '查看或修改工作日待办提醒设置：morning 早上提醒（默认工作日 09:00，提醒当天待办）、evening 晚上下班提醒（默认工作日 18:00，提醒填写今天各项进展）、weekly 每周周报（默认每周五 17:00，基于本周待办与完成度自动生成周报）。' +
      'morning / evening 可分别开关、修改时间（24 小时制 HH:MM），并可设置重复日 days（1=周一 … 7=周日，默认 [1,2,3,4,5] 即周一至周五；[1,2,3,4,5,6,7] 为每天；开启时至少选一天），例如“只在周一、三、五提醒”传 days:[1,3,5]。' +
      'weekly 可开关、改时间，还可改星期（weekday：1=周一 … 7=周日，或“周五”）；周报本身不支持多选星期几。' +
      'autoInject 控制是否每轮自动把今日待办注入系统提示（默认开启）；关闭后助手不再自动看到今日清单，需要时用 todo_query / todo_day 查询即可。不传任何修改字段时仅查看当前设置。' +
      'sortMode 控制待办列表排序：默认 "auto" 按优先级高→低、同优先级按计划完成时间（fixDue）早→晚排序（未填日期的排后，置顶事项始终在最前）；"manual" 使用拖拽/手动排序的顺序。' +
      '当用户说“早上 8 点半提醒我”“只在工作日提醒我”“晚上 7 点提醒填进展”“周报改到周五下午 5 点”“关掉早上提醒”“关掉自动注入/改成我主动查询”“查看提醒设置”时调用。' +
      '到点时 DSH 未运行也没关系：当天稍后启动会补发当天错过的提醒；周报会补发最近一次错过的周期。修改设置后从下一次到点开始生效。',
    parameters: {
      type: 'object',
      properties: {
        morning: {
          type: 'object',
          description: '早上提醒设置',
          properties: {
            enabled: { type: 'boolean', description: '是否开启' },
            time: { type: 'string', description: '提醒时间，24 小时制 HH:MM，例如 09:00' },
            days: {
              type: 'array',
              items: { type: 'integer', minimum: 1, maximum: 7 },
              description: '重复日：1=周一 … 7=周日；默认 [1,2,3,4,5]（工作日）；[1,2,3,4,5,6,7] 为每天。开启时至少选择一天',
            },
          },
        },
        evening: {
          type: 'object',
          description: '晚上下班提醒设置（提醒填写当天待办进展）',
          properties: {
            enabled: { type: 'boolean', description: '是否开启' },
            time: { type: 'string', description: '提醒时间，24 小时制 HH:MM，例如 18:00' },
            days: {
              type: 'array',
              items: { type: 'integer', minimum: 1, maximum: 7 },
              description: '重复日：1=周一 … 7=周日；默认 [1,2,3,4,5]（工作日）；[1,2,3,4,5,6,7] 为每天。开启时至少选择一天',
            },
          },
        },
        weekly: {
          type: 'object',
          description: '每周周报设置',
          properties: {
            enabled: { type: 'boolean', description: '是否开启' },
            weekday: { type: 'string', description: '周几生成周报：1=周一 … 7=周日，或“周五”“星期五”等；也接受数字 1-7' },
            time: { type: 'string', description: '生成时间，24 小时制 HH:MM，例如 17:00' },
          },
        },
        autoInject: { type: 'boolean', description: '是否每轮自动把今日待办注入系统提示（默认 true）。设为 false 后不再自动注入，助手需要时用 todo_query / todo_day 查询' },
        sortMode: { type: 'string', enum: ['auto', 'manual'], description: '待办列表排序方式：auto（默认）按优先级高→低、计划完成时间早→晚排序；manual 使用手动拖拽顺序' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const patch = {}
      for (const k of ['morning', 'evening', 'weekly']) {
        if (a[k] !== undefined && a[k] !== null) patch[k] = a[k]
      }
      if (a.autoInject !== undefined && a.autoInject !== null) patch.autoInject = a.autoInject
      if (a.sortMode !== undefined && a.sortMode !== null) patch.sortMode = a.sortMode
      if (Object.keys(patch).length) store.updateSettings(patch)
      return formatSettings(store.getSettings())
    },
  }

  const reportTool = {
    name: 'todo_weekly_report',
    description:
      '基于一周的待办事项、完成度、进度留痕与每日总结生成或查看工作周报（Markdown 文本，含本周概览、主要进展、每日记录与下周关注）。' +
      'generate=true（默认）时：该周已有周报内容则直接返回已保存的内容、不重新生成；该周还没有周报时由当前默认模型根据本周完成情况撰写并保存（模型不可用时自动回退为规则版并在结果中提示）。' +
      'regenerate=true 才会强制重新生成并覆盖已有内容（仅在用户明确要求“重新生成周报”时使用）；generate=false 仅返回已保存的周报内容（未生成过则返回空字符串，不保存、不调用模型）。' +
      '当用户说“写周报”“生成本周周报”“看看上周的周报”“导出周报”时调用。week 默认 this（本周），可为 last（上周）或任意日期 YYYY-MM-DD（取所在周，周一至周日）。' +
      'generate 默认 true；已有内容不会自动重新生成。',
    parameters: {
      type: 'object',
      properties: {
        week: { type: 'string', description: 'this（默认，本周）/ last（上周）/ 任意日期 YYYY-MM-DD' },
        generate: { type: 'boolean', description: '是否生成并保存周报快照（已有内容时不重新生成），默认 true' },
        regenerate: { type: 'boolean', description: '强制重新生成并覆盖已有周报（默认 false，仅在用户明确要求重新生成时使用）' },
        format: { type: 'string', enum: ['markdown', 'json'], description: '输出格式，默认 markdown' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const week = a.week === undefined || a.week === null ? 'this' : a.week
      const generate = a.generate !== false
      const regenerate = a.regenerate === true
      const stored = store.getReport(week).stored
      const hasContent = stored && typeof stored.content === 'string' && stored.content.trim() !== ''
      let report = stored
      if (regenerate || (generate && !hasContent)) {
        report = await draftWeeklyWithModel(week, { trigger: 'manual' })
      }
      if (a.format === 'json') return JSON.stringify(report || { ...store.getReport(week), content: '' }, null, 2)
      return report && typeof report.content === 'string' ? report.content : ''
    },
  }

  const restoreTool = {
    name: 'todo_restore',
    description:
      '从回收站恢复被删除的工作待办事项（删除后进入回收站并保留 30 天，过期自动清理）。' +
      '当用户说“把刚才误删的那条待办恢复回来”“找回删掉的事项”时调用。可用 id（回收站事项 id）或 title（匹配最近删除的同标题事项，或唯一的包含匹配）。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '被删除事项的 id；与 title 二选一' },
        title: { type: 'string', description: '被删除事项的标题（先精确匹配，再按包含匹配，取最近删除的）' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const entries = store.trashEntries()
      let entry = null
      const id = cleanText(a.id)
      const title = cleanTitleForMatch(a.title)
      if (id) {
        entry = entries.find((e) => e.item.id === id) || null
      } else if (title) {
        entry =
          entries.find((e) => cleanTitleForMatch(e.item.title) === title) ||
          entries.find((e) => cleanTitleForMatch(e.item.title).includes(title) || title.includes(cleanTitleForMatch(e.item.title))) ||
          null
      } else {
        throw new TodoError('需要提供回收站事项的 id 或 title')
      }
      if (!entry) throw new TodoError('回收站中没有找到匹配的待办事项')
      const item = store.restoreItem(entry.item.id)
      return formatRestored(item, localDateString(store.now()))
    },
  }

  const carryTool = {
    name: 'todo_carry_over',
    description:
      '把此前尚未完成（逾期）的待办事项结转到新的日期（默认今天）：事项日期改为目标日期，保留原进度与进度历史，并记录“顺延自”原日期；目标日期已有同名事项时跳过。' +
      '当用户说“把没做完的带到今天”“把之前未完成的顺延过来”“未完成事项结转”时调用。',
    parameters: {
      type: 'object',
      properties: {
        toDate: { type: 'string', description: '结转到哪一天：YYYY-MM-DD 或 today / yesterday / tomorrow（今天/昨天/明天），默认今天' },
        ids: { type: 'array', items: { type: 'string' }, description: '只结转指定 id 的事项；省略则结转所有早于目标日期且未完成的事项' },
      },
      required: [],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const result = store.carryOver(a.toDate, { ids: a.ids })
      return formatCarried(result, localDateString(store.now()))
    },
  }

  const reorderTool = {
    name: 'todo_reorder',
    description:
      '手动调整某一天待办事项的显示顺序（拖拽排序 / 置顶的助手入口）。ids 需要按期望的显示顺序列出该日期的全部事项 id；置顶事项始终排在最前。' +
      '应用手动顺序后列表会切换到“手动排序”模式（可在设置中切回 auto 按优先级 + 计划完成时间自动排序）。' +
      '当用户说“把 xx 排到最前面”“调整一下今天待办的顺序”“把 A 放到 B 后面”时调用；只想固定某一项在最前时用 todo_update 的 pinned: true 更简单。',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '日期，YYYY-MM-DD 或 today/yesterday/tomorrow，默认今天' },
        ids: { type: 'array', items: { type: 'string' }, description: '该日期全部事项的 id，按期望显示顺序排列' },
      },
      required: ['ids'],
    },
    output: TEXT_OUTPUT,
    execute: async (args) => {
      const a = args && typeof args === 'object' ? args : {}
      const store = getStore()
      store.refresh()
      const result = store.reorderItems(a.date, a.ids)
      return formatReordered(result, localDateString(store.now()))
    },
  }

  return [addTool, updateTool, queryTool, dayTool, summaryTool, settingsTool, reportTool, restoreTool, carryTool, reorderTool]
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sendJson(res, status, body) {
  if (res.writableEnded) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function isSameOrigin(req) {
  const headers = req.headers ?? {}
  const origin = headers.origin
  if (!origin) return true
  const host = headers.host
  if (!host) return false
  try {
    return new URL(String(origin)).host === String(host)
  } catch {
    return false
  }
}

function readJsonBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        settled = true
        reject(new TodoError('请求体过大'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch {
        reject(new TodoError('请求体不是有效的 JSON'))
      }
    })
    req.on('error', (err) => {
      if (settled) return
      settled = true
      reject(err)
    })
  })
}

// ---------------------------------------------------------------------------
// Plugin entry
// ---------------------------------------------------------------------------

export function apply(ctx, config = {}) {
  let store = null
  const getStore = () => {
    if (!store) {
      const custom = typeof config?.dataFile === 'string' && config.dataFile.trim() ? config.dataFile.trim() : ''
      const file = custom ? path.resolve(custom) : path.join(dshHomeDir(), 'storages', 'workday-todos', 'data.json')
      store = new TodoStore(file)
    }
    return store
  }
  let workingDirectory = null
  ctx.inject(['workingDirectory'], (c) => {
    workingDirectory = c.workingDirectory
    c.effect(() => () => {
      workingDirectory = null
    })
  })
  const getWorkingDirectory = () => workingDirectory

  // Read the user's default model lazily so a host without an LLM still falls
  // back to the rule-based drafts.
  const currentModel = () => {
    let llm = null
    let selection = null
    try {
      llm = ctx.get('llm')
    } catch {
      llm = null
    }
    try {
      selection = ctx.get('agentDefaultModel')?.currentSelection?.() ?? null
    } catch {
      selection = null
    }
    return { llm, selection }
  }

  // Draft a day's work summary with the user's default model.
  const draftSummaryWithModel = async (date) => {
    const s = getStore()
    return generateSummaryDraft({ date, store: s, ...currentModel() })
  }

  // Generate and persist a weekly report with the user's default model.
  const draftWeeklyWithModel = async (week, { trigger = 'manual' } = {}) => {
    const s = getStore()
    const now = s.now()
    const weekStart = s.resolveWeekStart(week, now)
    const report = await generateWeeklyReport({ weekStart, store: s, trigger, now, ...currentModel() })
    return s.saveReport(weekStart, report, { now })
  }

  // Reminder scheduler: checks while the host is alive and catches up on
  // start-up when a reminder time passed while DSH was not running.
  let ticking = false
  const tick = async () => {
    if (ticking) return
    ticking = true
    try {
      const s = getStore()
      s.refresh()
      // A due weekly reminder gets a model-written report before it fires, so
      // the reminder dialog opens with the final report already in place —
      // but only when the week has no report content yet. A report that
      // already has content is never regenerated automatically.
      const due = s.dueReminderOccurrences()
      const preparedReports = {}
      for (const occ of due) {
        if (occ.kind !== 'weekly') continue
        const weekStart = weekStartOf(occ.date)
        const existing = s.data.reports && s.data.reports[weekStart]
        if (existing && typeof existing.content === 'string' && existing.content.trim()) continue
        try {
          preparedReports[weekStart] = await generateWeeklyReport({
            weekStart,
            store: s,
            trigger: 'auto',
            now: s.now(),
            ...currentModel(),
          })
        } catch (err) {
          console.error(`[workday-todos] weekly report generation failed: ${err?.message ?? err}`)
        }
      }
      s.tickReminders(s.now(), { preparedReports })
    } catch (err) {
      console.error(`[workday-todos] reminder tick failed: ${err?.message ?? err}`)
    } finally {
      ticking = false
    }
  }
  ctx.effect(() => {
    tick()
    const timer = setInterval(tick, 15000)
    if (typeof timer.unref === 'function') timer.unref()
    return () => clearInterval(timer)
  })

  ctx.inject(['tools'], (c) => {
    c.effect(() => {
      const disposers = []
      for (const tool of buildTools({
        getStore,
        getWorkingDirectory,
        generateSummaryDraft: draftSummaryWithModel,
        generateWeeklyReport: draftWeeklyWithModel,
      })) {
        disposers.push(c.tools.register(tool))
      }
      return () => {
        for (const dispose of disposers.reverse()) {
          try {
            if (typeof dispose === 'function') dispose()
          } catch {
            // best-effort cleanup
          }
        }
      }
    })
  })

  // Let the assistant see today's todos (with ids) on every turn, so a short
  // progress sentence updates the existing item instead of creating duplicates.
  ctx.inject(['systemPrompt'], (c) => {
    c.effect(() =>
      c.systemPrompt.section({
        name: 'workday-todos:today',
        order: 230,
        interpolate: false,
        text: () => buildTodayContext(getStore()),
      }),
    )
  })

  ctx.inject(['webServer'], (c) => {
    c.effect(() =>
      c.webServer.register({
        kind: 'exact',
        path: '/workday-todos/api/state',
        handler: async (req, res) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' })
          try {
            const s = getStore()
            s.refresh()
            sendJson(res, 200, { ok: true, today: localDateString(new Date()), data: s.data })
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err?.message ?? String(err) })
          }
        },
      }),
    )
    c.effect(() =>
      c.webServer.register({
        kind: 'exact',
        path: '/workday-todos/api/op',
        handler: async (req, res) => {
          if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' })
          if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'Forbidden' })
          try {
            const body = await readJsonBody(req)
            const op = body && typeof body === 'object' ? body.op : undefined
            const payload = body && typeof body.payload === 'object' && body.payload !== null ? body.payload : {}
            const s = getStore()
            s.refresh()
            let result
            switch (op) {
              case 'add':
                result = s.addItems(payload)
                break
              case 'update': {
                if (!payload.id) throw new TodoError('缺少事项 id')
                const patch = payload.patch && typeof payload.patch === 'object' ? payload.patch : {}
                result = { item: s.updateItem(String(payload.id), patch) }
                break
              }
              case 'reorder':
                result = s.reorderItems(payload.date, payload.ids)
                break
              case 'remove':
                result = { item: s.removeItem(String(payload.id)) }
                break
              case 'restore':
                result = { item: s.restoreItem(String(payload.id ?? '')) }
                break
              case 'purgeTrash':
                result = s.purgeFromTrash(String(payload.id ?? ''))
                break
              case 'emptyTrash':
                result = s.emptyTrash()
                break
              case 'snoozeReminder':
                result = s.snoozeReminder(String(payload.id ?? ''), payload.minutes === undefined ? 10 : payload.minutes)
                break
              case 'silenceReminder':
                result = s.silenceReminder(String(payload.id ?? ''))
                break
              case 'carryOver':
                result = s.carryOver(payload.toDate, { ids: payload.ids })
                break
              case 'setNote':
                result = s.setNote(payload.date, payload.note)
                break
              case 'setSummary':
                result = s.setSummary(payload.date, payload.summary)
                break
              case 'summaryDraft': {
                const date = normalizeDate(payload.date, localDateString(s.now()))
                result = await draftSummaryWithModel(date)
                break
              }
              case 'settings':
                result = { settings: s.updateSettings(payload) }
                break
              case 'report': {
                const week = payload.week ?? 'this'
                if (payload.generate === true) await draftWeeklyWithModel(week, { trigger: 'manual' })
                result = { ...s.getReport(week), weeks: s.listReports() }
                break
              }
              case 'reportEdit': {
                const week = payload.week ?? 'this'
                s.editReport(week, payload.content)
                result = { ...s.getReport(week), weeks: s.listReports() }
                break
              }
              case 'ackReminder':
                result = s.ackReminder(String(payload.id ?? ''))
                break
              case 'ackAllReminders':
                result = s.ackAllReminders()
                break
              default:
                throw new TodoError(`未知操作 "${String(op)}"`)
            }
            sendJson(res, 200, { ok: true, today: localDateString(new Date()), data: s.data, result })
          } catch (err) {
            sendJson(res, err instanceof TodoError ? 400 : 500, { ok: false, error: err?.message ?? String(err) })
          }
        },
      }),
    )
  })
}
