import test from 'node:test'
import assert from 'node:assert/strict'
import { buildProjectFacet, filterByProject, projectValueOf, NO_PROJECT } from '../src/client/utils.js'

const items = [
  { id: 'a1', project: 'dsh-workday-todos', status: 'todo' },
  { id: 'a2', project: ' dsh-workday-todos ', status: 'done' },
  { id: 'b1', project: 'llm-event-hub', status: 'doing' },
  { id: 'n1', project: '', status: 'todo' },
  { id: 'n2', status: 'done' },
]

test('projectValueOf trims names and groups empty projects under NO_PROJECT', () => {
  assert.equal(projectValueOf({ project: '  llm-event-hub  ' }), 'llm-event-hub')
  assert.equal(projectValueOf({ project: '' }), NO_PROJECT)
  assert.equal(projectValueOf({}), NO_PROJECT)
  assert.equal(projectValueOf(null), NO_PROJECT)
})

test('buildProjectFacet counts every status for order and the active status for counts', () => {
  const all = buildProjectFacet(items, 'all', 'all')
  assert.deepEqual(
    all.projects.map((p) => [p.label, p.total, p.count]),
    [
      ['dsh-workday-todos', 2, 2],
      ['', 2, 2],
      ['llm-event-hub', 1, 1],
    ],
  )
  assert.equal(all.active, 'all')

  const todo = buildProjectFacet(items, 'todo', 'all')
  assert.deepEqual(
    todo.projects.map((p) => [p.label, p.total, p.count]),
    [
      ['dsh-workday-todos', 2, 1],
      ['', 2, 1],
      ['llm-event-hub', 1, 0],
    ],
  )
})

test('buildProjectFacet keeps a selected project and falls back to all when it is gone', () => {
  assert.equal(buildProjectFacet(items, 'all', 'llm-event-hub').active, 'llm-event-hub')
  assert.equal(buildProjectFacet(items, 'all', 'missing-project').active, 'all')
  assert.equal(buildProjectFacet(items, 'all', NO_PROJECT).active, NO_PROJECT)
  assert.equal(buildProjectFacet([], 'all', 'llm-event-hub').active, 'all')
})

test('filterByProject narrows to one project and leaves the list untouched for all', () => {
  assert.equal(filterByProject(items, 'all'), items)
  assert.deepEqual(
    filterByProject(items, 'dsh-workday-todos').map((it) => it.id),
    ['a1', 'a2'],
  )
  assert.deepEqual(
    filterByProject(items, NO_PROJECT).map((it) => it.id),
    ['n1', 'n2'],
  )
  assert.deepEqual(filterByProject(items, 'llm-event-hub').map((it) => it.id), ['b1'])
})
