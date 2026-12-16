import type { Page } from '@playwright/test'
import { serve } from '../../server/http.ts'
import { provider } from '../../server/provider.ts'
import { isolated } from '../support/db.ts'
import { expect, test as base } from './session.ts'

// Exercise the production sandbox and disabled provider, not a simulated health response.
export const test = base.extend<{ manualURL:string }>({
  manualURL: async ({ page, context }, use) => {
    const db = await isolated()
    const close = await serve(db.store,provider('disabled'),'127.0.0.1',0,false,{trials:true})
    const attempts:string[] = []
    context.on('request',req => {
      if (req.method() === 'POST' && /\/(jobs|content)$/.test(req.url())) attempts.push(req.url())
    })
    try {
      await use('http://127.0.0.1:' + close.port)
      expect(attempts).toEqual([])
    } finally {
      await page.close()
      await close()
      await db.drop(true)
    }
  },
})

export const button = (page:Page,name:string) => page.getByRole('button',{name,exact:true})
export const preview = (page:Page) => page.frameLocator('iframe[title="应用预览"]')
