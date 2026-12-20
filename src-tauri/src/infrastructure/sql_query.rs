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
  let mut iter = values.into_iter().peekable();
  debug_assert!(
    iter.peek().is_some(),
    "IN () is invalid SQL; skip the query instead"
  );
  qb.push("(");
  let mut separated = qb.separated(", ");
  for value in iter {
    separated.push_bind(value.to_string());
  }
  separated.push_unseparated(")");
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn push_in_binds_one_value() {
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT id FROM address_entries WHERE id IN ");
    push_in_binds(&mut qb, ["a"].into_iter());
    assert_eq!(qb.sql().as_str(), "SELECT id FROM address_entries WHERE id IN (?)");
  }

  #[test]
  fn push_in_binds_multiple_values() {
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT id FROM address_entries WHERE id IN ");
    push_in_binds(&mut qb, ["a", "b", "c"].into_iter());
    assert_eq!(
      qb.sql().as_str(),
      "SELECT id FROM address_entries WHERE id IN (?, ?, ?)"
    );
  }

  #[test]
  #[cfg(debug_assertions)]
  #[should_panic(expected = "IN () is invalid SQL")]
  fn push_in_binds_rejects_empty() {
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT id FROM address_entries WHERE id IN ");
    push_in_binds(&mut qb, std::iter::empty::<&str>());
  }
}
