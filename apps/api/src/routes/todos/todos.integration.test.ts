import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { eq } from 'drizzle-orm'
import app from '../../app.js'
import db, { client } from '../../db/index.js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import {
    MIGRATIONS_FOLDER,
    MIGRATIONS_SCHEMA,
    MIGRATIONS_TABLE,
} from '../../db/migrations-table.js'
import { todos, users } from '../../db/schema.js'
import { hashPassword } from '../../lib/auth.js'
import { truncateBusinessTables, req } from '../../test/helpers.js'

/**
 * todos 集成测试:归属权(user_id 过滤)+ not-found 语义(B3:400→404)
 */
const hasDb = !!process.env.TEST_DATABASE_URL

const U1 = {
    id: 'c0000000-0000-4000-8000-000000000001',
    email: 'todo1@test.local',
    username: '用户一',
}
const U2 = {
    id: 'd0000000-0000-4000-8000-000000000002',
    email: 'todo2@test.local',
    username: '用户二',
}

describe.skipIf(!hasDb)('todos integration (real PG)', () => {
    beforeAll(async () => {
        await migrate(db, {
            migrationsFolder: MIGRATIONS_FOLDER,
            migrationsTable: MIGRATIONS_TABLE,
            migrationsSchema: MIGRATIONS_SCHEMA,
        })
        const hash = await hashPassword('password123')
        await db
            .insert(users)
            .values([
                { ...U1, password: hash },
                { ...U2, password: hash },
            ])
            .onConflictDoNothing()
    })

    beforeEach(async () => {
        await truncateBusinessTables(db)
    })

    afterAll(async () => {
        await client.end({ timeout: 2 })
    })

    const NO_ID = '00000000-0000-4000-8000-0000000000ff'

    it('同一节日可保存为个人倒数日，重复保存保留同一条记录', async () => {
        const holidayKey = '2026-12-25:christmas'
        const saveHoliday = (user: typeof U1, fields = {}) => req(app, user, '/todos', {
            method: 'POST',
            body: JSON.stringify({
                content: '圣诞节', startDate: '2026-12-25', endDate: '2026-12-25', allDay: true,
                holidayKey, ...fields,
            }),
        })
        const created = await saveHoliday(U1, { countdown: 'pinned' })
        expect(created.status).toBe(200)
        const original = await created.json()
        expect(original).toMatchObject({ holidayKey, countdown: 'pinned' })

        const saved = await saveHoliday(U1, { content: '圣诞聚会', countdown: 'pinned' })
        expect(await saved.json()).toMatchObject({ id: original.id, content: '圣诞聚会', countdown: 'pinned' })
        const other = await saveHoliday(U2)
        expect(other.status).toBe(200)
        expect((await other.json()).id).not.toBe(original.id)

        const mismatched = await saveHoliday(U1, { startDate: '2026-12-24' })
        expect(mismatched.status).toBe(422)
        const december = await req(app, U1, '/todos/by-month?year=2026&month=12')
        expect(await december.json()).toEqual([expect.objectContaining({ holidayKey, content: '圣诞聚会' })])
    })

    it('倒数日按用户隔离，创建和并发置顶后每人最多保留一条置顶', async () => {
        const createCountdown = async (user: typeof U1, content: string, countdown?: string) => {
            const response = await req(app, user, '/todos', {
                method: 'POST',
                body: JSON.stringify({ content, countdown, startDate: '2027-02-06', endDate: '2027-02-06' }),
            })
            expect(response.status).toBe(200)
            return response.json()
        }
        const setPin = (id: string) => req(app, U1, `/todos/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ countdown: 'pinned' }),
        })
        const list = async (user: typeof U1) => {
            const response = await req(app, user, '/todos/countdowns')
            expect(response.status).toBe(200)
            return response.json() as Promise<Array<{ id: string; countdown: string }>>
        }

        const ordinary = await createCountdown(U1, '普通待办')
        expect(ordinary.countdown).toBe('normal')
        const first = await createCountdown(U1, '第一个倒数日', 'pinned')
        const second = await createCountdown(U1, '第二个倒数日', 'pinned')
        const other = await createCountdown(U2, '另一账号的倒数日', 'pinned')
        expect(await list(U1)).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: first.id, countdown: 'countdown' }),
            expect.objectContaining({ id: second.id, countdown: 'pinned' }),
        ]))
        expect((await setPin(other.id)).status).toBe(404)
        expect((await list(U1)).find((item) => item.countdown === 'pinned')?.id).toBe(second.id)

        const responses = await Promise.all([setPin(first.id), setPin(second.id)])
        expect(responses.map((response) => response.status)).toEqual([200, 200])
        const own = await list(U1)
        expect(own).toHaveLength(2)
        const pinned = own.filter((item) => item.countdown === 'pinned')
        expect(pinned).toHaveLength(1)
        expect(await list(U2)).toEqual([expect.objectContaining({ id: other.id, countdown: 'pinned' })])

        const deleted = await req(app, U1, `/todos/${pinned[0]!.id}`, { method: 'DELETE' })
        expect(deleted.status).toBe(200)
        expect(await list(U1)).toEqual([expect.objectContaining({ countdown: 'countdown' })])
    })

    it('年度热力图按开始日合计自己的计划，跨天与完成状态不影响计数', async () => {
        const plans = [
            { userId: U1.id, startDate: '2026-01-01', endDate: '2026-01-03', completed: true },
            { userId: U1.id, startDate: '2026-01-01', endDate: '2026-01-01', completed: false },
            { userId: U1.id, startDate: '2026-12-31', endDate: '2027-01-02', completed: false },
            { userId: U1.id, startDate: '2025-12-31', endDate: '2026-01-02', completed: true },
            { userId: U2.id, startDate: '2026-01-01', endDate: '2026-01-01', completed: true },
        ]
        await db.insert(todos).values(plans.map((plan) => ({ content: '测试计划', ...plan })))
        const response = await req(app, U1, '/todos/activity?year=2026')
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual([
            { date: '2026-01-01', count: 2 },
            { date: '2026-12-31', count: 1 },
        ])
    })

    it('create → toggle → toggle:打卡状态来回切换,只动自己的行', async () => {
        const created = await req(app, U1, '/todos', {
            method: 'POST',
            body: JSON.stringify({
                content: '背单词',
                startDate: '2026-10-16',
                endDate: '2026-10-16',
            }),
        })
        expect(created.status).toBe(200)
        const todo = await created.json()

        const t1 = await req(app, U1, `/todos/${todo.id}/toggle`, { method: 'PATCH' })
        expect(t1.status).toBe(200)
        expect(await t1.json()).toMatchObject({ id: todo.id, completed: true })

        const t2 = await req(app, U1, `/todos/${todo.id}/toggle`, { method: 'PATCH' })
        expect((await t2.json()).completed).toBe(false)
    })

    it('不存在的 id:update / remove / toggle 一律 404(以前是 400,B3)', async () => {
        for (const [method, path] of [
            ['PATCH', `/todos/${NO_ID}`],
            ['DELETE', `/todos/${NO_ID}`],
            ['PATCH', `/todos/${NO_ID}/toggle`],
        ] as const) {
            const res = await req(app, U1, path, {
                method,
                body: method === 'PATCH' && !path.includes('toggle')
                    ? JSON.stringify({ content: '改内容' })
                    : undefined,
            })
            expect(res.status).toBe(404)
            expect(await res.json()).toMatchObject({ message: 'Todo not found', code: 'NOT_FOUND' })
        }
    })

    it('归属权:U2 动不了 U1 的 todo', async () => {
        const created = await req(app, U1, '/todos', {
            method: 'POST',
            body: JSON.stringify({
                content: 'U1 的日程',
                startDate: '2026-10-16',
                endDate: '2026-10-16',
            }),
        })
        const { id } = await created.json()

        const removed = await req(app, U2, `/todos/${id}`, { method: 'DELETE' })
        expect(removed.status).toBe(404)

        // U2 造一条同名,确认 U1 的行没被动
        await req(app, U2, '/todos', {
            method: 'POST',
            body: JSON.stringify({
                content: 'U2 的日程',
                startDate: '2026-10-16',
                endDate: '2026-10-16',
            }),
        })
        const rows = await db.select().from(todos).where(eq(todos.userId, U1.id))
        expect(rows).toHaveLength(1)
    })

    it('by-date / by-month:跨天事件覆盖与月份交集', async () => {
        await req(app, U1, '/todos', {
            method: 'POST',
            body: JSON.stringify({
                content: '跨天事件',
                startDate: '2026-10-15',
                endDate: '2026-10-17',
            }),
        })

        // 16 号落在区间内 → 命中
        const byDate = await (await req(app, U1, '/todos/by-date?date=2026-10-16')).json()
        expect(byDate).toHaveLength(1)
        // 18 号不在 → 空
        const miss = await (await req(app, U1, '/todos/by-date?date=2026-10-18')).json()
        expect(miss).toHaveLength(0)
        // 月交集查询能看到
        const byMonth = await (await req(app, U1, '/todos/by-month?year=2026&month=10')).json()
        expect(byMonth).toHaveLength(1)
    })

    it('拖动跨月计划后，新日历月份读取得到保存位置与原内容', async () => {
        const [plan] = await db.insert(todos).values({
            userId: U1.id, content: '跨月移动', allDay: true, completed: true,
            startDate: '2026-10-30', endDate: '2026-11-02',
        }).returning({ id: todos.id })
        const changed = await req(app, U1, `/todos/${plan!.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
                startDate: '2026-11-30', endDate: '2026-12-03',
                startTime: '00:00', endTime: '23:59:59', allDay: true,
            }),
        })
        expect(changed.status).toBe(200)
        expect(await changed.json()).toMatchObject({ content: '跨月移动', completed: true, endDate: '2026-12-03' })
        expect(await (await req(app, U1, '/todos/by-month?year=2026&month=10')).json()).toEqual([])
        expect(await (await req(app, U1, '/todos/by-month?year=2026&month=12')).json())
            .toMatchObject([{ id: plan!.id, startDate: '2026-11-30', endDate: '2026-12-03' }])
    })

    it('by-month:读到覆盖整个月的计划', async () => {
        const [plan] = await db.insert(todos).values({
            userId: U1.id, content: '长期安排', startDate: '2026-09-28', endDate: '2026-11-02',
        }).returning({ id: todos.id })
        expect(await (await req(app, U1, '/todos/by-month?year=2026&month=10')).json()).toMatchObject([{ id: plan!.id }])
        expect(await (await req(app, U2, '/todos/by-month?year=2026&month=10')).json()).toEqual([])
    })
})
