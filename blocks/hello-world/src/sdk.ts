import { NotionDataSource } from '@notionhq/custom-blocks/data-sources'
import { NotionPage as PageRef, createPage, type NotionPageData, type NotionPagePropertyWrites, type UpdatePageArgs } from '@notionhq/custom-blocks/pages'
import { useQuerySubscription, useViewer } from '@notionhq/custom-blocks/react'
import { useEffect, useMemo, useState } from 'react'

/** A source-scoped page reference paired with the immutable snapshot used to render it. */
export type NotionPage = {
  id: string
  ref: PageRef
  icon: NotionPageData['icon']
  getPropertyByKey: NotionPageData['getPropertyByKey']
  updateByKey: (args: UpdatePageArgs) => ReturnType<PageRef['updateByKey']>
  archive: () => ReturnType<PageRef['archive']>
}
function wrap(page: PageRef, data: NotionPageData): NotionPage {
  if (!('pageId' in page.target)) throw new Error('Expected a source row')
  return { id: page.target.pageId, ref: page, icon: data.icon,
    getPropertyByKey: data.getPropertyByKey,
    updateByKey: args => page.updateByKey(args), archive: () => page.archive() }
}
export function useDataSource(key: string, options: { limit: number }) {
  const q = useQuerySubscription(NotionDataSource.fromKey(key).createQuery(), options)
  const items = useMemo(() => q.items.map(({page, data}) => wrap(page, data)), [q.items])
  return { items, hasMore: q.hasMore, isLoading: q.status === 'loading', error: q.status === 'error' ? q.error : null }
}
export async function createRow(key: string, properties: NotionPagePropertyWrites) {
  return createPage({ parent: NotionDataSource.fromKey(key), properties })
}
export async function readRow(page: PageRef) {
  const result = await page.get()
  if (result.status === 'error') throw new Error(`Saved, but could not read back the record: ${result.error.message}. Check the list before retrying.`)
  return wrap(result.page, result.data)
}
export function useCurrentUser() {
  const viewer = useViewer()
  const user = viewer.status === 'success' && viewer.type === 'user' ? viewer.user : null
  const [profile, setProfile] = useState({ name: '', avatar_url: '', person: { email: '' } })
  useEffect(() => {
    let active = true
    if (user) Promise.all([user.getName(), user.getAvatarUrl()]).then(([name, avatar]) => {
      if (active) setProfile({ name: name.status === 'success' ? name.name ?? '' : '', avatar_url: avatar.status === 'success' ? avatar.avatarUrl ?? '' : '', person: { email: '' } })
    }).catch(() => {})
    return () => { active = false }
  }, [user])
  return profile
}
