import { and, eq, ne, sql } from 'drizzle-orm'
import type { z } from 'zod'
import db from '../../db/index.js'
import { todos, users, type insertTodosSchema } from '../../db/schema.js'

type TodoInput = z.output<typeof insertTodosSchema>
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

async function lockCountdownPin(tx: Transaction, userId: string) {
    // Serialize replacements for this user, including when they have no pinned countdown yet.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update')
}

function clearCountdownPin(tx: Transaction, userId: string) {
    return tx.update(todos).set({ countdown: 'countdown' })
        .where(and(eq(todos.userId, userId), eq(todos.countdown, 'pinned')))
}

export function createTodo(
    userId: string,
    input: TodoInput,
    writer?: Transaction,
) {
    const insert = (target: Pick<typeof db, 'insert'>) => {
        const statement = target.insert(todos).values({ ...input, userId })
        const save = input.holidayKey
            ? statement.onConflictDoUpdate({
                target: [todos.userId, todos.holidayKey],
                set: { ...input, description: input.description ?? null },
            })
            : statement
        return save.returning().then(([created]) => created)
    }

    if (input.countdown !== 'pinned') return insert(writer ?? db)

    const pinAndInsert = async (tx: Transaction) => {
        await lockCountdownPin(tx, userId)
        await clearCountdownPin(tx, userId)
        return insert(tx)
    }
    return writer ? pinAndInsert(writer) : db.transaction(pinAndInsert)
}

export function updateTodo(userId: string, id: string, input: Partial<TodoInput>) {
    const ownedTodo = and(eq(todos.id, id), eq(todos.userId, userId))
    const update = (target: Pick<typeof db, 'update'>) =>
        target.update(todos).set(input).where(ownedTodo).returning().then(([updated]) => updated)

    if (input.countdown !== 'pinned') return update(db)

    return db.transaction(async (tx) => {
        await lockCountdownPin(tx, userId)
        const [target] = await tx.select({ countdown: todos.countdown }).from(todos).where(ownedTodo).for('update')
        if (!target) return undefined
        if (target.countdown !== 'pinned') await clearCountdownPin(tx, userId)
        return update(tx)
    })
}

export function listCountdowns(userId: string) {
    return db.select({ id: todos.id, content: todos.content, startDate: todos.startDate, countdown: todos.countdown })
        .from(todos)
        .where(and(eq(todos.userId, userId), ne(todos.countdown, 'normal')))
        .orderBy(todos.startDate, todos.id)
}

export async function completeTodo(userId: string, id: string) {
    const [updated] = await db.update(todos)
        .set({ completed: true, updatedAt: sql`case when ${todos.completed} then ${todos.updatedAt} else now() end` })
        .where(and(eq(todos.id, id), eq(todos.userId, userId)))
        .returning({ id: todos.id, completed: todos.completed })
    return updated
}
