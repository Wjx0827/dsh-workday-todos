import { API_STATE, API_OP } from './constants.js'

// -----------------------------------------------------------------------
// API
// -----------------------------------------------------------------------
export async function apiState() {
  const res = await fetch(API_STATE, { method: 'GET', cache: 'no-store', headers: { accept: 'application/json' } })
  let body = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok || !body || body.ok !== true) throw new Error((body && body.error) || `HTTP ${res.status}`)
  return body
}
export async function apiOp(op, payload) {
  const res = await fetch(API_OP, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ op, payload }),
  })
  let body = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok || !body || body.ok !== true) throw new Error((body && body.error) || `HTTP ${res.status}`)
  return body
}
