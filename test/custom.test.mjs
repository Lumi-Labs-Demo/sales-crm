import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { TEXT_ENTRY_LIMIT, typedText } from '../blocks/hello-world/src/richText.ts'

const SRC = new URL('../blocks/hello-world/src/', import.meta.url)
const read = file => readFile(new URL(file, SRC), 'utf8')

test('registers the Sales CRM block with all seven data sources', async () => {
  const s = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8')
  assert.match(s, /customBlock\('salesCrm'/)
  for (const key of ['accounts', 'opportunities', 'calls', 'tickets', 'ticketLinks', 'activities', 'journeyActions']) {
    assert.match(s, new RegExp(`\\b${key}:\\s*\\{`), `missing data source ${key}`)
  }
})

test('typedText writes typed plain-text entries', () => {
  assert.deepEqual(typedText('Discovery meeting'), [{ type: 'text', text: { content: 'Discovery meeting' } }])
})

test('typedText turns an empty value into an empty array', () => {
  assert.deepEqual(typedText(''), [])
  assert.deepEqual(typedText(undefined), [])
})

test('typedText splits long values without dropping content', () => {
  const long = 'a'.repeat(TEXT_ENTRY_LIMIT * 2 + 37)
  const entries = typedText(long)
  assert.equal(entries.length, 3)
  assert.ok(entries.every(e => e.type === 'text' && e.text.content.length <= TEXT_ENTRY_LIMIT))
  assert.equal(entries.map(e => e.text.content).join(''), long)
})

test('activity and journey writes go through typedText', async () => {
  const activity = await read('ActivityDialog.tsx')
  assert.match(activity, /title:\s*typedText\(activityTitle\.trim\(\)\)/)
  assert.match(activity, /richText:\s*typedText\(activityNotes\.trim\(\)\)/)
  const journey = await read('Journey.tsx')
  assert.match(journey, /title:\s*typedText\(/)
  assert.match(journey, /richText:\s*typedText\(/)
})

test('no component builds an untyped text entry by hand', async () => {
  for (const file of (await readdir(SRC)).filter(f => /\.tsx?$/.test(f) && f !== 'richText.ts')) {
    assert.doesNotMatch(await read(file), /text:\s*\{\s*content:/, `${file} should use typedText()`)
  }
})

test('journeys stay labelled as design only', async () => {
  const journey = await read('Journey.tsx')
  assert.match(journey, /Design only/)
  assert.match(journey, /do not run/i)
})

test('typedText never splits an emoji across entries', () => {
  const value = 'a'.repeat(TEXT_ENTRY_LIMIT - 1) + '🚀' + 'b'.repeat(10)
  const entries = typedText(value)
  assert.equal(entries.map(e => e.text.content).join(''), value)
  assert.ok(entries.every(e => e.text.content.length <= TEXT_ENTRY_LIMIT))
  assert.ok(entries.every(e => !/[\uD800-\uDBFF]$/.test(e.text.content)))
})

test('phone-sized frames render the dedicated mobile app', async () => {
  const app = await read('App.tsx')
  assert.match(app, /COMPACT_WIDTH = 720/)
  assert.match(app, /new ResizeObserver\(/)
  assert.match(app, /compact \? \(\s*<div className="app m-app">\s*<MobileApp crm=\{crm\} \/>/)
})

test('the mobile app reuses the shared write paths', async () => {
  const mobile = await read('Mobile.tsx')
  assert.doesNotMatch(mobile, /dataSources\.|updateByKey|\.archive\(/, 'Mobile.tsx should not write to Notion directly')
  assert.match(mobile, /crm\.logActivity\(/)
  assert.match(mobile, /<Journey \/>/)
})

test('mobile inputs use 16px text so phones do not zoom on focus', async () => {
  const css = await read('index.css')
  assert.match(css, /\.m-search input \{[^}]*font-size: 16px/)
  assert.match(css, /\.m-app \.input \{[^}]*font-size: 16px/)
})

test('migration uses scoped references and live query snapshots', async () => {
  const sdk = await read('sdk.ts')
  assert.match(sdk, /useQuerySubscription/)
  assert.match(sdk, /NotionDataSource\.fromKey/)
  assert.match(sdk, /await page\.get\(\)/)
  const s = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8')
  for (const action of ['page.read', 'page.insert', 'page.update', 'page.archive', 'user.read']) assert.ok(s.includes(`"${action}"`))
})
