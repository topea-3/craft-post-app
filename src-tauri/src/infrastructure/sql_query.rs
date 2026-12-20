//! sqlx 0.9 向けの動的 SQL ヘルパー。
//!
//! `audited_query` に渡す文字列は、静的 SQL と `?` プレースホルダだけで組み立てる。
//! ユーザー入力は bind する。`IN (...)` は `QueryBuilder` で組み立てる。

use sqlx::sqlite::SqliteArguments;
use sqlx::{QueryBuilder, Sqlite};

pub type SqliteQuery<'q> = sqlx::query::Query<'q, Sqlite, SqliteArguments>;

/// 監査済みの動的 SQL。呼び出し側は静的断片とプレースホルダ以外を連結しないこと。
pub fn audited_query(sql: impl Into<String>) -> SqliteQuery<'static> {
  sqlx::query(sqlx::AssertSqlSafe(sql.into()))
}

pub fn push_in_binds<'a, I>(qb: &mut QueryBuilder<Sqlite>, values: I)
where
  I: IntoIterator<Item = &'a str>,
{
  qb.push("(");
  let mut first = true;
  for value in values {
    if !first {
      qb.push(", ");
    }
    first = false;
    qb.push_bind(value.to_string());
  }
  qb.push(")");
}
