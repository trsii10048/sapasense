import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildSql, type ImportedReview } from '../../../scripts/import-reviews'
import { d1Api } from '../../../sync-server/db'
import { sqliteD1 } from '../../../sync-server/sqlite-shim'

const items = JSON.parse(readFileSync(new URL('../../../sync-server/imported-reviews.json', import.meta.url), 'utf8')) as ImportedReview[]
const schema = readFileSync(new URL('../../../sync-server/schema.sql', import.meta.url), 'utf8')

describe('import nhận xét (Nhan_xet_SapaSense.docx)', () => {
  it('has 100 reviews with valid stars and a comment', () => {
    expect(items).toHaveLength(100)
    expect(new Set(items.map(i => i.n)).size).toBe(100)
    for (const i of items) { expect(i.ratings.overall).toBeGreaterThanOrEqual(1); expect(i.ratings.overall).toBeLessThanOrEqual(5); expect(i.comment.length).toBeGreaterThan(0) }
  })
  it('loads into the reviews table, and running it twice adds nothing', async () => {
    const db = sqliteD1(); await db.exec(schema)
    const api = d1Api(db)
    const { sql, count } = buildSql(items)
    expect(count).toBe(100)
    for (let k = 0; k < 2; k++) for (const line of sql.split('\n').filter(l => l.startsWith('INSERT'))) await db.prepare(line).run()
    expect(await api.listReviews(1000)).toHaveLength(100)
  })
})
