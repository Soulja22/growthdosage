import { integer, sqliteTable, text, primaryKey, index } from 'drizzle-orm/sqlite-core';
export const readers = sqliteTable('readers', {
  userId: text('user_id').primaryKey(),
  createdAt: integer('created_at').notNull(),
});
export const progress = sqliteTable('progress', {
  userId: text('user_id').notNull().references(() => readers.userId),
  assignmentId: integer('assignment_id').notNull(),
  checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
  revision: integer('revision').notNull().default(1),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.assignmentId] })]);

export const googleAccounts = sqliteTable('google_accounts', {
  userId: text('user_id').primaryKey().references(() => readers.userId),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
});
export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').notNull().references(() => readers.userId),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('sessions_expiry').on(table.expiresAt)]);
export const oauthAttempts = sqliteTable('oauth_attempts', {
  stateHash: text('state_hash').primaryKey(),
  browserHash: text('browser_hash').notNull(),
  verifier: text('verifier').notNull(),
  nonce: text('nonce').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('oauth_attempts_expiry').on(table.expiresAt)]);
