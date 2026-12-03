/**
 * hlsEdu 数据库 schema
 *
 * 对应旧 NestJS + MySQL 项目的 6 张表(视频相关的 videos / collections /
 * learning_progress 本轮不迁)。差异点见每张表的注释。
 */
import {
    boolean,
    check,
    date,
    index,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    vector,
    varchar,
} from 'drizzle-orm/pg-core';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

// ============================================================
// enum 类型
// MySQL 的 enum(...) → PG 的 pgEnum,建表时约束住取值,与原行为一致
// ============================================================

/** questions.type */
export const questionTypeEnum = pgEnum('question_type', ['markdown', 'text']);
/** questions.difficulty */
export const difficultyEnum = pgEnum('difficulty', ['easy', 'medium', 'hard']);
/** questions.visibility:shared = 所有登录用户可见可练;private = 仅创建者 */
export const questionVisibilityEnum = pgEnum('question_visibility', ['shared', 'private']);
/** question_stats.status */
export const questionStatusEnum = pgEnum('question_status', [
    'not_started',
    'in_progress',
    'completed',
]);
/** questions.status / articles.status:公开站的内容审核状态(面试站 P0)。
 *  与 question_status(练习进度)是两回事 —— 一个管内容能不能见公网,一个管用户练没练
 *  human_pending = AI 审核通过、等待人工裁决(2026-10-20 起人工审核强制,AI 只做前置) */
export const reviewStatusEnum = pgEnum('review_status', [
    'draft',
    'pending_review',
    'human_pending',
    'approved',
    'rejected',
]);

/** users.role:后台权限(user=普通,admin=可看审核工作台/人工裁决/发布) */
export const userRoleEnum = pgEnum('user_role', ['user', 'admin']);

// ============================================================
// users
// 旧表 password 存 bcrypt hash(Nest 侧 bcrypt.hash(pw, 10)),原样保留以便搬存量数据
// ============================================================

export const users = pgTable(
    'users',
    {
        // MySQL 是 varchar(36) 存 uuid 字符串;这里换 PG 原生 uuid。
        // 存量数据不一定都是合法 uuid(旧代码是应用生成 id,没约束),
        // 由 scripts/migrate-mysql-to-pg.ts 统一检查并重映射
        id: uuid('id').primaryKey().defaultRandom(),
        email: varchar('email', { length: 255 }).notNull(),
        // bcrypt hash,不返回给前端
        password: varchar('password', { length: 255 }).notNull(),
        username: varchar('username', { length: 100 }),
        // 头像存储路径(不含域名)。本轮没有 /users/avatar 接口,先保留字段
        avatarPath: varchar('avatar_path', { length: 500 }),
        // 后台权限:admin 才能看审核工作台、人工裁决、发布(2026-10-20 加)
        // role 不进 JWT —— 每次请求查库判定,改角色即时生效
        role: userRoleEnum('role').default('user').notNull(),
        // 注册时的 IP 哈希(sha256+盐 截断,不存裸 IP):防同 IP 批量注册多号
        createdIpHash: varchar('created_ip_hash', { length: 32 }),
        /**
         * 邮箱验证时间,null = 未验证。
         * 注册后发一封带 HMAC 签名链接的邮件,用户点开 → 前端调
         * POST /auth/email/verify → 写入这里。token 无状态、不落库
         * (见 lib/email-token.ts),所以这张表只需要记「验证过没有」。
         */
        emailVerifiedAt: timestamp('email_verified_at', { mode: 'date' }),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [
        uniqueIndex('users_email_idx').on(t.email),
        // 同 IP 注册频控的查询路径(hash + 时间范围)
        index('users_created_ip_hash_idx').on(t.createdIpHash, t.createdAt),
    ],
);

export const selectUsersSchema = createSelectSchema(users);

export const systemEvents = pgTable('system_events', {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id'),
    targetId: uuid('target_id'),
    action: varchar('action', { length: 32 }).notNull(),
    status: integer('status').notNull(),
    source: varchar('source', { length: 16 }),
    requestId: varchar('request_id', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (t) => [
    index('system_events_date_idx').on(t.createdAt, t.id),
    index('system_events_actor_date_idx').on(t.actorId, t.createdAt),
    index('system_events_action_date_idx').on(t.action, t.createdAt),
]);
// 密码哈希绝不能进响应体,这里直接 omit
export const selectUserSchema = selectUsersSchema.omit({ password: true });
export const insertUsersSchema = createInsertSchema(users).omit({
    id: true,
    createdAt: true,
    updatedAt: true,
});

// ============================================================
// banks —— 题库/合集(面试站 P0):聚合页是铺页面主力
// ============================================================

export const banks = pgTable(
    'banks',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        slug: varchar('slug', { length: 255 }).notNull(),
        title: varchar('title', { length: 255 }).notNull(),
        description: text('description'),
        // 封面路径(本地 static;图片上传 P3 才有,先存路径)
        cover: varchar('cover', { length: 500 }),
        tags: jsonb('tags').$type<string[]>(),
        // 归属与 questions 同口径:创建者可管理,删号级联
        createdBy: uuid('created_by')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [uniqueIndex('banks_slug_idx').on(t.slug)],
);

export const selectBanksSchema = createSelectSchema(banks);
export const insertBanksSchema = createInsertSchema(banks).omit({
    id: true,
    createdBy: true,
    createdAt: true,
    updatedAt: true,
});

// ============================================================
// questions —— 题库
// ============================================================

export const questions = pgTable(
    'questions',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        title: varchar('title', { length: 255 }).notNull(),
        type: questionTypeEnum('type').default('text').notNull(),
        content: text('content').notNull(),
        answer: text('answer').notNull(),
        difficulty: difficultyEnum('difficulty').default('medium').notNull(),
        /**
         * 标签数组。MySQL 是 json 列,这里用 jsonb —— 支持 @> 包含操作符,
         * 正好替换掉旧代码里的 JSON_CONTAINS(q.tags, '"x"')
         */
        tags: jsonb('tags').$type<string[]>(),
        /**
         * 三级标签(2026-10-28):
         *  direction   方向(前端/后端/算法/Agent/计算机基础,单选)
         *  techStack   技术栈(Vue/React/JavaScript/MySQL...,单选主栈)
         *  knowledgePoints 知识点(闭包/事件循环/B+树...,1-4 个)
         * tags 仍保留为"三者并集 + 旧标签",兼容旧搜索/旧标签页
         */
        direction: varchar('direction', { length: 32 }),
        techStack: varchar('tech_stack', { length: 64 }),
        knowledgePoints: jsonb('knowledge_points').$type<string[]>(),
        // 题库可见性:shared = 所有登录用户可见可练;private = 仅创建者。
        // 默认 shared —— 存量数据语义即共享,ALTER TABLE 加列时一并带上默认值
        visibility: questionVisibilityEnum('visibility').default('shared').notNull(),
        // 创建者,由 handler 注入、客户端不可传。
        // NOT NULL + FK CASCADE:本库历史题目已完成归属(见 docs runbook),
        // "无主人人可删"的宽容逻辑删除 —— 删号经 CASCADE 连带删掉名下题目
        createdBy: uuid('created_by')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),

        // ===== 面试站 P0:公开发布链(见 docs/interview-site-mvp-plan.md §2.1)=====
        // 审核状态:draft 建完没送审;pending_review 在 agent/人审队列;
        // approved 才会出现在公开读接口;rejected 不对外
        status: reviewStatusEnum('status').default('draft').notNull(),
        // AI 审核总分 0-100(agent 五维加权和)
        reviewScore: integer('review_score'),
        // 完整审核报告(分维度得分 + 修改建议),后台直接渲染
        reviewResult: jsonb('review_result').$type<Record<string, unknown>>(),
        // 内容指纹:agent 幂等 —— 题目没改(contentHash 不变)就不重审
        contentHash: varchar('content_hash', { length: 64 }),
        // SEO URL。由标题生成;存量题在迁移里给 q-<md5> 兜底,agent 清洗时再美化
        slug: varchar('slug', { length: 255 }),
        // 列表/meta/OG 摘要,agent 生成
        summary: text('summary'),
        publishedAt: timestamp('published_at', { mode: 'date' }),
        // 热榜计数(MVP 不做严格去重,P3 再按 IP+天去重)
        viewCount: integer('view_count').default(0).notNull(),
        // pgvector 语义向量:爬取管线 P3.5 的向量去重用(HNSW + cosine)
        embedding: vector('embedding', { dimensions: 1536 }),
        // 所属题库/合集;一题可不属于任何 bank
        bankId: uuid('bank_id').references(() => banks.id, { onDelete: 'set null' }),

        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [
        index('questions_created_at_idx').on(t.createdAt),
        // 支持 tags 的 @> 包含查询走 GIN 索引
        index('questions_tags_idx').using('gin', t.tags),
        // 三级标签筛选
        index('questions_direction_idx').on(t.direction),
        index('questions_tech_stack_idx').on(t.techStack),
        index('questions_points_idx').using('gin', t.knowledgePoints),
        // 可见性过滤(shared OR created_by = me)与 owner 权限校验都会扫这个
        index('questions_created_by_idx').on(t.createdBy),
        // 公开站按 slug 读详情
        uniqueIndex('questions_slug_idx').on(t.slug),
        // 公开列表:status + 发布时间排序
        index('questions_status_published_idx').on(t.status, t.publishedAt),
        // HNSW 向量索引(cosine 距离),P3.5 向量去重 top-k 用
        index('questions_embedding_idx').using(
            'hnsw',
            t.embedding.op('vector_cosine_ops'),
        ),
    ],
);

export const selectQuestionsSchema = createSelectSchema(questions);
export const insertQuestionsSchema = createInsertSchema(questions)
    // createdBy 同样由中间件注入(handler 里总会用当前用户覆盖),
    // 不 omit 掉的话会出现在 OpenAPI 契约里,让人以为可以伪造归属
    .omit({
        id: true,
        createdBy: true,
        createdAt: true,
        updatedAt: true,
        // 发布链字段全部系统管理(审核 agent / 发布动作),不走创建表单
        status: true,
        reviewScore: true,
        reviewResult: true,
        contentHash: true,
        slug: true,
        summary: true,
        publishedAt: true,
        viewCount: true,
        embedding: true,
    })
    .extend({
        // visibility 由前端出题/编辑表单选择,默认进共享题库
        visibility: z.enum(['shared', 'private']).default('shared'),
        // 前端 CreateQuestionDto 里 type/difficulty 是可选的,带默认值
        type: z.enum(['markdown', 'text']).default('text'),
        difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
        title: z.string().min(1),
        content: z.string(),
        answer: z.string(),
        bankId: z.string().uuid().optional(),
    });
export const updateQuestionsSchema = insertQuestionsSchema.partial();

// ============================================================
// question_stats —— 每用户每题的练习状态(复合主键)
// ============================================================

export const questionStats = pgTable(
    'question_stats',
    {
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        questionId: uuid('question_id')
            .notNull()
            .references(() => questions.id, { onDelete: 'cascade' }),
        totalAttempts: integer('total_attempts').default(0).notNull(),
        correctAttempts: integer('correct_attempts').default(0).notNull(),
        lastAttemptAt: timestamp('last_attempt_at', { mode: 'date' }),
        firstCorrectAt: timestamp('first_correct_at', { mode: 'date' }),
        completedAt: timestamp('completed_at', { mode: 'date' }),
        // 历史最快用时(秒),null = 还没答对过
        bestTime: integer('best_time'),
        status: questionStatusEnum('status').default('not_started').notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.questionId] }),
        // 统计页大量按 user_id + status 查询
        index('question_stats_user_status_idx').on(t.userId, t.status),
        // 最近完成列表按 first_correct_at 倒序
        index('question_stats_user_first_correct_idx').on(t.userId, t.firstCorrectAt),
    ],
);

export const selectQuestionStatsSchema = createSelectSchema(questionStats);

export const learningDays = pgTable('learning_days', {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
}, (t) => [
    primaryKey({ columns: [t.userId, t.day] }),
    index('learning_days_day_user_idx').on(t.day, t.userId),
]);

export const learningLeaderboardMembers = pgTable('learning_leaderboard_members', {
    userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    aliasId: uuid('alias_id').defaultRandom().notNull(),
    enabled: boolean('enabled').notNull(),
});

// ============================================================
// question_attempts —— 每次答题的明细流水
// is_correct: MySQL 是 tinyint 当布尔用,这里换 PG 真 boolean
// ============================================================

export const questionAttempts = pgTable(
    'question_attempts',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        questionId: uuid('question_id')
            .notNull()
            .references(() => questions.id, { onDelete: 'cascade' }),
        userAnswer: text('user_answer'),
        isCorrect: boolean('is_correct').default(false).notNull(),
        // 本次作答用时(秒)
        timeSpent: integer('time_spent'),
        // 第几次尝试,从 1 开始
        attemptCount: integer('attempt_count').default(1).notNull(),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
    },
    (t) => [
        // 答题历史按 user + question 倒序
        index('question_attempts_user_question_idx').on(t.userId, t.questionId, t.createdAt),
        // 练习趋势图:某用户近 N 天的答题记录(按天 group by)
        index('question_attempts_user_created_idx').on(t.userId, t.createdAt),
    ],
);

export const selectQuestionAttemptsSchema = createSelectSchema(questionAttempts);
export const insertQuestionAttemptsSchema = createInsertSchema(questionAttempts).omit({
    id: true,
    createdAt: true,
});

// ============================================================
// todos —— 日历打卡,支持跨天事件(start_date ~ end_date)
// ============================================================

export const todoCountdownEnum = pgEnum('todo_countdown', ['normal', 'countdown', 'pinned']);

export const todos = pgTable(
    'todos',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        // MySQL 是 date 类型(无时分秒),这里保持 date
        startDate: date('start_date').notNull(),
        endDate: date('end_date').notNull(),
        /**
         * MySQL 的 time 类型在 drizzle-pg 上支持不佳,且前端本来就当字符串用
         * ('HH:mm'),直接存 text 'HH:mm' 最省事,也避免驱动层的时区转换
         */
        startTime: varchar('start_time', { length: 8 }).default('00:00').notNull(),
        endTime: varchar('end_time', { length: 8 }).default('23:59').notNull(),
        content: text('content').notNull(),
        color: varchar('color', { length: 20 }).default('#00a76f').notNull(),
        description: text('description'),
        allDay: boolean('all_day').default(false).notNull(),
        completed: boolean('completed').default(false).notNull(),
        countdown: todoCountdownEnum('countdown').default('normal').notNull(),
        holidayKey: varchar('holiday_key', { length: 64 }),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [
        // 按月查 / 按天查都按 start_date 范围扫
        index('todos_user_start_date_idx').on(t.userId, t.startDate),
        uniqueIndex('todos_one_pinned_countdown_idx').on(t.userId).where(sql`${t.countdown} = 'pinned'`),
        uniqueIndex('todos_user_holiday_idx').on(t.userId, t.holidayKey),
        check('todos_holiday_date_check', sql`${t.holidayKey} is null or (
            ${t.allDay} and ${t.startDate} = ${t.endDate} and ${t.startDate} = split_part(${t.holidayKey}, ':', 1)::date
        )`),
    ],
);

export const selectTodosSchema = createSelectSchema(todos);

export const mcpKeys = pgTable('mcp_keys', {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 80 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    canWrite: boolean('can_write').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index('mcp_keys_user_idx').on(t.userId)]);

export const mcpOAuthGrants = pgTable('mcp_oauth_grants', {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    grantId: text('grant_id').notNull().unique(),
    interactionId: text('interaction_id').notNull().unique(),
    clientId: text('client_id').notNull(),
    clientName: text('client_name').notNull(),
    scopes: text('scopes').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (t) => [index('mcp_oauth_grants_user_idx').on(t.userId)]);

export const mcpOAuthRecords = pgTable('mcp_oauth_records', {
    model: text('model').notNull(),
    idHash: text('id_hash').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    grantId: text('grant_id'),
    uid: text('uid'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
}, (t) => [
    primaryKey({ columns: [t.model, t.idHash] }),
    index('mcp_oauth_records_grant_idx').on(t.grantId),
    index('mcp_oauth_records_uid_idx').on(t.uid),
    index('mcp_oauth_records_expiry_idx').on(t.expiresAt),
]);

export const mcpTodoRequests = pgTable('mcp_todo_requests', {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    requestId: varchar('request_id', { length: 100 }).notNull(),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    result: jsonb('result').$type<{
        id: string
        content: string
        startDate: string
        endDate: string
        completed: boolean
    }>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [
    primaryKey({ columns: [t.userId, t.requestId] }),
    index('mcp_todo_requests_expiry_idx').on(t.expiresAt),
]);

export const insertTodosSchema = createInsertSchema(todos)
    // userId 由 cookieAuth 中间件注入,不让客户端传 ——
    // 否则就是越权往别人名下写数据;而且它是 notNull,不 omit 掉校验必挂
    .omit({ id: true, userId: true, createdAt: true, updatedAt: true })
    .extend({
        // 前端可能传完整 ISO 时间串("2026-01-15T00:00:00.000Z"),
        // 这里只取日期部分,跟旧代码 new Date(dto.startDate) 的最终效果一致
        startDate: z.coerce.string().transform((v) => v.slice(0, 10)),
        endDate: z.coerce.string().transform((v) => v.slice(0, 10)),
        content: z.string().min(1),
        color: z.string().default('#00a76f'),
        startTime: z.string().default('00:00'),
        endTime: z.string().default('23:59'),
        allDay: z.boolean().default(false),
        completed: z.boolean().default(false),
        holidayKey: z.string().max(64).regex(/^\d{4}-\d{2}-\d{2}:[a-z0-9-]+$/).optional(),
        description: z.string().optional(),
    });

// ============================================================
// 以下为面试站 P0 新增(见 docs/interview-site-mvp-plan.md §2.1)
// ============================================================

// ============================================================
// question_views —— 浏览去重流水(面试站 S4 反爬)
// 同一 IP 哈希 + 同一天 + 同一题 = 一行;unique 约束兜底重复插入
// ============================================================
export const questionViews = pgTable(
    'question_views',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        questionId: uuid('question_id')
            .notNull()
            .references(() => questions.id, { onDelete: 'cascade' }),
        // YYYY-MM-DD(UTC);按天分位,便于定期清理
        day: date('day').notNull(),
        // sha256(ip + day) 截断 32 位:不存裸 IP,保留去重能力
        ipHash: varchar('ip_hash', { length: 32 }).notNull(),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex('question_views_dedup_idx').on(t.questionId, t.day, t.ipHash),
        index('question_views_day_idx').on(t.day),
    ],
);

// ============================================================
// articles —— 原创图文 / 荐文卡(kind 区分)
// ============================================================

/** articles.kind:own = 站内原创;curated = 外链导读(评论必填) */
export const articleKindEnum = pgEnum('article_kind', ['own', 'curated']);

export const articles = pgTable(
    'articles',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        slug: varchar('slug', { length: 255 }).notNull(),
        title: varchar('title', { length: 255 }).notNull(),
        cover: varchar('cover', { length: 500 }),
        kind: articleKindEnum('kind').default('own').notNull(),
        // own:正文 markdown
        contentMd: text('content_md'),
        // curated:外链导读
        externalUrl: varchar('external_url', { length: 1000 }),
        sourceDomain: varchar('source_domain', { length: 255 }),
        // curated 必填 2-3 句点评(why worth reading)
        comment: text('comment'),
        excerpt: text('excerpt'),
        // 关联的题目 id(内链:文章 ↔ 题目互挂)
        relatedQuestionIds: jsonb('related_question_ids').$type<string[]>(),
        tags: jsonb('tags').$type<string[]>(),
        // 审核链与 questions 同构:agent 评分 + 阈值
        status: reviewStatusEnum('status').default('draft').notNull(),
        reviewScore: integer('review_score'),
        reviewResult: jsonb('review_result').$type<Record<string, unknown>>(),
        contentHash: varchar('content_hash', { length: 64 }),
        publishedAt: timestamp('published_at', { mode: 'date' }),
        viewCount: integer('view_count').default(0).notNull(),
        createdBy: uuid('created_by')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [
        uniqueIndex('articles_slug_idx').on(t.slug),
        index('articles_status_published_idx').on(t.status, t.publishedAt),
    ],
);

export const selectArticlesSchema = createSelectSchema(articles);
export const insertArticlesSchema = createInsertSchema(articles).omit({
    id: true,
    createdBy: true,
    createdAt: true,
    updatedAt: true,
    status: true,
    reviewScore: true,
    reviewResult: true,
    contentHash: true,
    publishedAt: true,
    viewCount: true,
});

// ============================================================
// collections —— 文章合集(专题):把一个主题下的多篇文章串成有序的系列
// 只放文章(不含题目),与 banks / tags 的「题目聚合」互不干扰
// ============================================================

export const collections = pgTable(
    'collections',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        slug: varchar('slug', { length: 255 }).notNull(),
        title: varchar('title', { length: 255 }).notNull(),
        /** 合集简介(前台详情页顶部 + 列表页摘要) */
        description: text('description'),
        cover: varchar('cover', { length: 500 }),
        /** 列表排序,小的在前;同值时按标题 */
        sort: integer('sort').default(0).notNull(),
        status: reviewStatusEnum('status').default('draft').notNull(),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [
        uniqueIndex('collections_slug_idx').on(t.slug),
        index('collections_status_sort_idx').on(t.status, t.sort),
    ],
);

export const selectCollectionsSchema = createSelectSchema(collections);
export const insertCollectionsSchema = createInsertSchema(collections).omit({
    id: true,
    createdAt: true,
    updatedAt: true,
    status: true,
});

/**
 * 合集 ↔ 文章 的有序关联。
 * sort 只在同一合集内有效,由后台整体替换(见 PUT /collections/{id}/articles)。
 */
export const collectionArticles = pgTable(
    'collection_articles',
    {
        collectionId: uuid('collection_id')
            .notNull()
            .references(() => collections.id, { onDelete: 'cascade' }),
        articleId: uuid('article_id')
            .notNull()
            .references(() => articles.id, { onDelete: 'cascade' }),
        sort: integer('sort').default(0).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.collectionId, t.articleId] }),
        index('collection_articles_article_idx').on(t.articleId),
    ],
);

// ============================================================
// tag_registry —— 标签聚合页的介绍文案登记
// 有 ≥240 字介绍才允许聚合页被搜索引擎收录,空页 noindex(防薄内容惩罚)
// ============================================================

export const tagRegistry = pgTable(
    'tag_registry',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        slug: varchar('slug', { length: 255 }).notNull(),
        name: varchar('name', { length: 100 }).notNull(),
        /** 三级标签维度:direction / stack / point;旧标签为 legacy */
        kind: varchar('kind', { length: 16 }).default('legacy').notNull(),
        description: text('description'),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .defaultNow()
            .notNull()
            .$onUpdate(() => new Date()),
    },
    (t) => [uniqueIndex('tag_registry_slug_idx').on(t.slug)],
);

export const selectTagRegistrySchema = createSelectSchema(tagRegistry);

// ============================================================
// review_logs —— AI 审核轨迹审计:agent 每跑一次落一行
// ============================================================

export const reviewLogs = pgTable(
    'review_logs',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        questionId: uuid('question_id')
            .notNull()
            .references(() => questions.id, { onDelete: 'cascade' }),
        // 触发时的内容指纹,便于回放"当时审的是什么版本"
        contentHash: varchar('content_hash', { length: 64 }),
        // agent 写回的状态判定
        verdict: reviewStatusEnum('verdict').notNull(),
        score: integer('score'),
        // 完整报告(五维得分 + 建议 + 口诀)
        report: jsonb('report').$type<Record<string, unknown>>(),
        model: varchar('model', { length: 100 }),
        latencyMs: integer('latency_ms'),
        // 来源:ai = agent 前置审核;human = 人工裁决(2026-10-20 加)
        source: varchar('source', { length: 10 }).default('ai').notNull(),
        // 人工裁决人(admin);AI 打回时为空
        reviewerId: uuid('reviewer_id').references(() => users.id, {
            onDelete: 'set null',
        }),
        // 人工意见 / 驳回理由
        note: text('note'),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
    },
    (t) => [
        index('review_logs_question_idx').on(t.questionId, t.createdAt),
        // 审计流水按时间倒序查
        index('review_logs_created_idx').on(t.createdAt),
    ],
);

// ============================================================
// media_assets —— 图片统一管理(2026-10-26)
// 所有通过后台上传的图片都落一行:文件写到 static 子域目录,
// 这里记录路径/URL/大小/上传人,供「图库」页面管理、查引用、清理孤儿文件。
// 外部 URL(历史内容里直接引用的)不进这张表。
// ============================================================

export const mediaAssets = pgTable(
    'media_assets',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        // 相对 UPLOAD_DIR 的路径,如 2026/10/<uuid>.webp
        path: varchar('path', { length: 500 }).notNull(),
        // 对外可访问 URL(static 子域)
        url: text('url').notNull(),
        mime: varchar('mime', { length: 100 }).notNull(),
        bytes: integer('bytes').notNull(),
        uploadedBy: uuid('uploaded_by').references(() => users.id, {
            onDelete: 'set null',
        }),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex('media_assets_path_idx').on(t.path),
        index('media_assets_created_idx').on(t.createdAt),
        index('media_assets_uploader_idx').on(t.uploadedBy, t.createdAt),
    ],
);

export const selectMediaAssetsSchema = createSelectSchema(mediaAssets);

// ============================================================
// ai_quota —— AI 审核每日配额(防滥用,2026-10-20)
// 每用户每天一行;used 在触发时 SQL 侧自增;跨天自然重置(新行)
// ============================================================

export const aiQuota = pgTable(
    'ai_quota',
    {
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        // UTC 日期分桶,与 question_views 的 day 口径一致
        day: date('day').notNull(),
        used: integer('used').default(0).notNull(),
    },
    (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

// ============================================================
// question_quota —— 普通用户投稿每日配额(2026-11-13)
// 和 ai_quota 同构:每用户每天一行,SQL 侧自增,删题不会重置计数
// (否则「提交 → 撤回 → 再提交」就能绕过日限额)
// ============================================================

export const questionQuota = pgTable(
    'question_quota',
    {
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        day: date('day').notNull(),
        used: integer('used').default(0).notNull(),
    },
    (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

// ============================================================
// 爬取管线占位表(P3.5 才写逻辑,P0 建表定形状)
// 链路:source → crawl_run → staging_question →(agent 出题/审核)→ 正式表
// ============================================================

export const sources = pgTable(
    'sources',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        // 稳定标识,如 'juejin-rss' / 'zhihu-rss' / 'jd-mining'
        key: varchar('key', { length: 100 }).notNull(),
        name: varchar('name', { length: 255 }).notNull(),
        // 适配器类型:P3.5 的源适配器接口按这个分发
        kind: varchar('kind', { length: 50 }).notNull(),
        url: varchar('url', { length: 1000 }),
        enabled: boolean('enabled').default(true).notNull(),
        // robots 检查时间与结论,合规红线留痕
        robotsCheckedAt: timestamp('robots_checked_at', { mode: 'date' }),
        robotsAllowed: boolean('robots_allowed'),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
    },
    (t) => [uniqueIndex('sources_key_idx').on(t.key)],
);

export const crawlRuns = pgTable(
    'crawl_runs',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        sourceId: uuid('source_id')
            .notNull()
            .references(() => sources.id, { onDelete: 'cascade' }),
        status: varchar('status', { length: 20 }).default('running').notNull(),
        itemCount: integer('item_count').default(0).notNull(),
        notes: text('notes'),
        startedAt: timestamp('started_at', { mode: 'date' }).defaultNow().notNull(),
        finishedAt: timestamp('finished_at', { mode: 'date' }),
    },
);

export const stagingQuestions = pgTable(
    'staging_questions',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        runId: uuid('run_id').references(() => crawlRuns.id, { onDelete: 'set null' }),
        sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }),
        // 原始情报:标题/链接只做选题线索,全链路原创化后不落原文(版权红线)
        rawTitle: text('raw_title'),
        rawUrl: varchar('raw_url', { length: 1000 }),
        // 近似去重指纹(simhash/minhash 的十六进制),管线②用
        fingerprint: varchar('fingerprint', { length: 128 }),
        // 适配器吐出的原始结构化载荷
        payload: jsonb('payload').$type<Record<string, unknown>>(),
        status: varchar('status', { length: 20 }).default('pending').notNull(),
        createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
    },
    (t) => [index('staging_questions_status_idx').on(t.status, t.createdAt)],
);
