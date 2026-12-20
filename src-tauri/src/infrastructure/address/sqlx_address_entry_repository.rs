use std::collections::HashMap;

use chrono::{DateTime, Utc};
use sqlx::{Row, SqlitePool};
use uuid::Uuid;

use crate::domain::address::address_entry::{AddressEntry, AddressEntryId};
use crate::domain::address::address_entry_repository::{
  AddressEntryRepository, AddressRepositoryError, AddressSearchQuery, DbAddressEntryRow,
  DbCoRecipientRow, Pagination, SortKey, SortOrder, UnsentNengaFromReceiptRow,
};
use crate::infrastructure::sql_like::escape_like_pattern;

pub(crate) const ADDRESS_ENTRY_SELECT_LIST: &str = "\
id, primary_last, primary_first, primary_kana_last, primary_kana_first, \
honorific, postal_code, prefecture, city, street, building, memo, \
nenga_send_target, archived_at, created_at, updated_at";

pub(crate) fn db_address_entry_row_from(row: &sqlx::sqlite::SqliteRow) -> DbAddressEntryRow {
  DbAddressEntryRow {
    id: row.get("id"),
    primary_last: row.get("primary_last"),
    primary_first: row.get("primary_first"),
    primary_kana_last: row.get("primary_kana_last"),
    primary_kana_first: row.get("primary_kana_first"),
    honorific: row.get("honorific"),
    postal_code: row.get("postal_code"),
    prefecture: row.get("prefecture"),
    city: row.get("city"),
    street: row.get("street"),
    building: row.get("building"),
    memo: row.get("memo"),
    nenga_send_target: row.get("nenga_send_target"),
    archived_at: row.get("archived_at"),
    created_at: row.get("created_at"),
    updated_at: row.get("updated_at"),
  }
}

fn build_search_where_clause(query: &AddressSearchQuery) -> String {
  let mut s = String::new();
  if !query.include_archived {
    s.push_str(" AND archived_at IS NULL");
  }
  if query.keyword.is_some() {
    s.push_str(
      " AND (
          primary_last      LIKE ? ESCAPE '\\' OR
          primary_first     LIKE ? ESCAPE '\\' OR
          primary_kana_last LIKE ? ESCAPE '\\' OR
          primary_kana_first LIKE ? ESCAPE '\\' OR
          prefecture || city || street || IFNULL(building, '') LIKE ? ESCAPE '\\' OR
          IFNULL(memo, '') LIKE ? ESCAPE '\\'
        )",
    );
  }
  s
}

fn build_search_order_clause(sort_key: SortKey, sort_order: SortOrder) -> String {
  let order = match (sort_key, sort_order) {
    (SortKey::NameKana, SortOrder::Asc) => {
      "COALESCE(primary_kana_last, primary_last) ASC, COALESCE(primary_kana_first, primary_first) ASC, id ASC"
    }
    (SortKey::NameKana, SortOrder::Desc) => {
      "COALESCE(primary_kana_last, primary_last) DESC, COALESCE(primary_kana_first, primary_first) DESC, id ASC"
    }
    (SortKey::UpdatedAt, SortOrder::Asc) => "updated_at ASC, id ASC",
    (SortKey::UpdatedAt, SortOrder::Desc) => "updated_at DESC, id ASC",
  };
  format!(" ORDER BY {}", order)
}

pub struct SqlxAddressEntryRepository {
  pool: SqlitePool,
}

impl SqlxAddressEntryRepository {
  pub fn new(pool: SqlitePool) -> Self {
    Self { pool }
  }
}

#[async_trait::async_trait]
impl AddressEntryRepository for SqlxAddressEntryRepository {
  async fn create(&self, entry: &AddressEntry) -> Result<(), AddressRepositoryError> {
    let mut tx = self.pool.begin().await?;

    let id = entry.id().as_uuid().to_string();
    let primary = entry.primary_name();
    let honorific = entry.honorific().as_str().to_string();
    let postal_code = entry.postal_code().value().to_string();
    let addr = entry.address();
    let memo_text = entry.memo().map(|m| m.text().to_string());
    let archived_at = entry.archived_at().map(|t| t.to_rfc3339());
    let created_at: DateTime<Utc> = entry.created_at();
    let updated_at: DateTime<Utc> = entry.updated_at();

    sqlx::query(
      r#"
        INSERT INTO address_entries (
          id,
          primary_last,
          primary_first,
          primary_kana_last,
          primary_kana_first,
          honorific,
          postal_code,
          prefecture,
          city,
          street,
          building,
          memo,
          nenga_send_target,
          archived_at,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      "#,
    )
    .bind(&id)
    .bind(primary.last())
    .bind(primary.first())
    .bind(primary.kana_last())
    .bind(primary.kana_first())
    .bind(&honorific)
    .bind(&postal_code)
    .bind(addr.prefecture())
    .bind(addr.city())
    .bind(addr.street())
    .bind(addr.building())
    .bind(memo_text)
    .bind(if entry.nenga_send_target() { 1i64 } else { 0i64 })
    .bind(archived_at)
    .bind(created_at.to_rfc3339())
    .bind(updated_at.to_rfc3339())
    .execute(&mut *tx)
    .await?;

    for (index, co) in entry.co_recipients().iter().enumerate() {
      let co_id = Uuid::new_v4().to_string();
      sqlx::query(
        r#"
          INSERT INTO address_co_recipients (
            id,
            address_entry_id,
            order_index,
            last,
            first,
            kana_last,
            kana_first,
            archived_at,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        "#,
      )
      .bind(co_id)
      .bind(&id)
      .bind(index as i64)
      .bind(co.last())
      .bind(co.first())
      .bind(co.kana_last())
      .bind(co.kana_first())
      .bind(created_at.to_rfc3339())
      .bind(updated_at.to_rfc3339())
      .execute(&mut *tx)
      .await?;
    }

    tx.commit().await?;
    Ok(())
  }

  async fn update(&self, entry: &AddressEntry) -> Result<(), AddressRepositoryError> {
    let mut tx = self.pool.begin().await?;

    let id = entry.id().as_uuid().to_string();
    let primary = entry.primary_name();
    let honorific = entry.honorific().as_str().to_string();
    let postal_code = entry.postal_code().value().to_string();
    let addr = entry.address();
    let memo_text = entry.memo().map(|m| m.text().to_string());
    let archived_at = entry.archived_at().map(|t| t.to_rfc3339());
    let created_at: DateTime<Utc> = entry.created_at();
    let updated_at: DateTime<Utc> = entry.updated_at();

    sqlx::query(
      r#"
        UPDATE address_entries
        SET
          primary_last = ?,
          primary_first = ?,
          primary_kana_last = ?,
          primary_kana_first = ?,
          honorific = ?,
          postal_code = ?,
          prefecture = ?,
          city = ?,
          street = ?,
          building = ?,
          memo = ?,
          nenga_send_target = ?,
          archived_at = ?,
          created_at = ?,
          updated_at = ?
        WHERE id = ?
      "#,
    )
    .bind(primary.last())
    .bind(primary.first())
    .bind(primary.kana_last())
    .bind(primary.kana_first())
    .bind(&honorific)
    .bind(&postal_code)
    .bind(addr.prefecture())
    .bind(addr.city())
    .bind(addr.street())
    .bind(addr.building())
    .bind(memo_text)
    .bind(if entry.nenga_send_target() { 1i64 } else { 0i64 })
    .bind(archived_at)
    .bind(created_at.to_rfc3339())
    .bind(updated_at.to_rfc3339())
    .bind(&id)
    .execute(&mut *tx)
    .await?;

    // 連名は一旦削除してから挿入し直すシンプルな方針。
    sqlx::query("DELETE FROM address_co_recipients WHERE address_entry_id = ?")
      .bind(&id)
      .execute(&mut *tx)
      .await?;

    for (index, co) in entry.co_recipients().iter().enumerate() {
      let co_id = Uuid::new_v4().to_string();
      sqlx::query(
        r#"
          INSERT INTO address_co_recipients (
            id,
            address_entry_id,
            order_index,
            last,
            first,
            kana_last,
            kana_first,
            archived_at,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        "#,
      )
      .bind(co_id)
      .bind(&id)
      .bind(index as i64)
      .bind(co.last())
      .bind(co.first())
      .bind(co.kana_last())
      .bind(co.kana_first())
      .bind(created_at.to_rfc3339())
      .bind(updated_at.to_rfc3339())
      .execute(&mut *tx)
      .await?;
    }

    tx.commit().await?;
    Ok(())
  }

  async fn find_by_id(
    &self,
    id: &AddressEntryId,
  ) -> Result<Option<AddressEntry>, AddressRepositoryError> {
    let id_str = id.as_uuid().to_string();

    let row = sqlx::query(&format!(
      "SELECT {ADDRESS_ENTRY_SELECT_LIST} FROM address_entries WHERE id = ?"
    ))
    .bind(&id_str)
    .fetch_optional(&self.pool)
    .await?;

    let Some(row) = row else {
      return Ok(None);
    };

    let entry_row = db_address_entry_row_from(&row);

    let co_rows = sqlx::query(
      r#"
        SELECT
          id,
          address_entry_id,
          order_index,
          last,
          first,
          kana_last,
          kana_first,
          created_at,
          updated_at
        FROM address_co_recipients
        WHERE address_entry_id = ?
        ORDER BY order_index ASC
      "#,
    )
    .bind(&id_str)
    .fetch_all(&self.pool)
    .await?;

    let co_recipients = co_rows
      .into_iter()
      .map(|r| DbCoRecipientRow {
        id: r.get("id"),
        address_entry_id: r.get("address_entry_id"),
        order_index: r.get("order_index"),
        last: r.get("last"),
        first: r.get("first"),
        kana_last: r.get("kana_last"),
        kana_first: r.get("kana_first"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
      })
      .collect();

    let entry = entry_row.into_domain(co_recipients)?;
    Ok(Some(entry))
  }

  async fn list_active(
    &self,
    pagination: Pagination,
  ) -> Result<Vec<AddressEntry>, AddressRepositoryError> {
    let rows = sqlx::query(&format!(
      "SELECT {ADDRESS_ENTRY_SELECT_LIST} \
       FROM address_entries \
       WHERE archived_at IS NULL \
       ORDER BY \
         COALESCE(primary_kana_last, primary_last) ASC, \
         COALESCE(primary_kana_first, primary_first) ASC, \
         id ASC \
       LIMIT ? OFFSET ?"
    ))
    .bind(pagination.limit)
    .bind(pagination.offset)
    .fetch_all(&self.pool)
    .await?;

    build_entries_with_co_recipients(rows, &self.pool).await
  }

  async fn search(
    &self,
    query: AddressSearchQuery,
  ) -> Result<(Vec<AddressEntry>, i64), AddressRepositoryError> {
    let where_clause = build_search_where_clause(&query);
    let order_clause = build_search_order_clause(query.sort_key.clone(), query.sort_order.clone());

    // 総件数取得（同じ WHERE で COUNT）
    let count_sql = format!("SELECT COUNT(*) AS cnt FROM address_entries WHERE 1 = 1 {}", where_clause);
    let mut count_q = sqlx::query(&count_sql);
    if let Some(keyword) = query.keyword.as_ref() {
      let kw = escape_like_pattern(keyword);
      for _ in 0..6 {
        count_q = count_q.bind(kw.clone());
      }
    }
    let total: i64 = count_q
      .fetch_one(&self.pool)
      .await?
      .get("cnt");

    let mut sql = format!(
      "SELECT {ADDRESS_ENTRY_SELECT_LIST} FROM address_entries WHERE 1 = 1 {where_clause} {order_clause}"
    );

    if query.pagination.is_some() {
      sql.push_str(" LIMIT ? OFFSET ?");
    }

    let mut q = sqlx::query(&sql);

    if let Some(keyword) = query.keyword.as_ref() {
      let kw = escape_like_pattern(keyword);
      for _ in 0..6 {
        q = q.bind(kw.clone());
      }
    }

    if let Some(p) = query.pagination {
      q = q.bind(p.limit).bind(p.offset);
    }

    let rows = q.fetch_all(&self.pool).await?;
    let entries = build_entries_with_co_recipients(rows, &self.pool).await?;
    Ok((entries, total))
  }

  async fn archive(&self, id: &AddressEntryId) -> Result<(), AddressRepositoryError> {
    let id_str = id.as_uuid().to_string();
    let now = Utc::now().to_rfc3339();

    let result = sqlx::query(
      r#"
        UPDATE address_entries
        SET archived_at = ?
        WHERE id = ?
      "#,
    )
    .bind(&now)
    .bind(id_str)
    .execute(&self.pool)
    .await?;

    if result.rows_affected() == 0 {
      return Err(AddressRepositoryError::NotFound);
    }

    Ok(())
  }

  async fn list_nenga_target_review(
    &self,
    nenga_year: i32,
    limit: i64,
  ) -> Result<Vec<AddressEntry>, AddressRepositoryError> {
    let mochu_year = nenga_year - 1;
    let sql = format!(
      "SELECT {ADDRESS_ENTRY_SELECT_LIST} \
       FROM address_entries \
       WHERE archived_at IS NULL \
         AND nenga_send_target = 1 \
         AND NOT EXISTS ( \
           SELECT 1 FROM postcard_receipts r \
           WHERE r.address_entry_id = address_entries.id \
             AND r.deleted_at IS NULL \
             AND r.category = 'mochu' \
             AND r.receipt_year = ? \
         ) \
         AND NOT EXISTS ( \
           SELECT 1 FROM postcard_receipts r \
           WHERE r.address_entry_id = address_entries.id \
             AND r.deleted_at IS NULL \
             AND r.category = 'nenga' \
             AND r.receipt_year = ? \
         ) \
       ORDER BY \
         COALESCE(primary_kana_last, primary_last) ASC, \
         COALESCE(primary_kana_first, primary_first) ASC, \
         id ASC \
       LIMIT ?"
    );
    let rows = sqlx::query(&sql)
      .bind(mochu_year)
      .bind(nenga_year)
      .bind(limit)
      .fetch_all(&self.pool)
      .await?;
    build_entries_with_co_recipients(rows, &self.pool).await
  }

  async fn disable_nenga_send_targets(
    &self,
    ids: &[String],
    updated_at: &str,
  ) -> Result<i64, AddressRepositoryError> {
    if ids.is_empty() {
      return Ok(0);
    }

    let mut tx = self.pool.begin().await?;
    let mut updated: i64 = 0;
    const IN_CHUNK_SIZE: usize = 100;
    for chunk in ids.chunks(IN_CHUNK_SIZE) {
      let placeholders = std::iter::repeat_n("?", chunk.len())
        .collect::<Vec<_>>()
        .join(",");
      let sql = format!(
        "UPDATE address_entries \
         SET nenga_send_target = 0, updated_at = ? \
         WHERE archived_at IS NULL \
           AND nenga_send_target = 1 \
           AND id IN ({placeholders})"
      );
      let mut q = sqlx::query(&sql).bind(updated_at);
      for id in chunk {
        q = q.bind(id);
      }
      let result = q.execute(&mut *tx).await?;
      updated += i64::try_from(result.rows_affected()).unwrap_or(i64::MAX);
    }
    tx.commit().await?;
    Ok(updated)
  }

  async fn list_nenga_send_excluded_ids(
    &self,
    active_only: bool,
  ) -> Result<Vec<Uuid>, AddressRepositoryError> {
    let sql = if active_only {
      "SELECT id FROM address_entries WHERE archived_at IS NULL AND nenga_send_target = 0"
    } else {
      "SELECT id FROM address_entries WHERE nenga_send_target = 0"
    };
    let rows = sqlx::query(sql).fetch_all(&self.pool).await?;
    let mut ids = Vec::with_capacity(rows.len());
    for row in rows {
      let id: String = row.get("id");
      let uuid = Uuid::parse_str(&id)
        .map_err(|e| AddressRepositoryError::InvalidPersistedData(e.to_string()))?;
      ids.push(uuid);
    }
    Ok(ids)
  }

  async fn list_unsent_nenga_from_receipts(
    &self,
    nenga_year: i32,
  ) -> Result<Vec<UnsentNengaFromReceiptRow>, AddressRepositoryError> {
    let previous_year = nenga_year - 1;
    let sql = "\
      SELECT \
        ae.id, ae.primary_last, ae.primary_first, ae.primary_kana_last, ae.primary_kana_first, \
        ae.honorific, ae.postal_code, ae.prefecture, ae.city, ae.street, ae.building, ae.memo, \
        ae.nenga_send_target, ae.archived_at, ae.created_at, ae.updated_at, \
        CASE WHEN EXISTS ( \
          SELECT 1 FROM postcard_receipts r \
          WHERE r.address_entry_id = ae.id \
            AND r.deleted_at IS NULL \
            AND r.category = 'mochu' \
            AND r.receipt_year = ? \
        ) THEN 1 ELSE 0 END AS previous_year_mochu, \
        ( \
          SELECT se.label \
          FROM sender_address_links sal \
          JOIN sender_entries se ON se.id = sal.sender_entry_id \
          WHERE sal.address_entry_id = ae.id \
            AND se.archived_at IS NULL \
          ORDER BY sal.updated_at DESC \
          LIMIT 1 \
        ) AS sender_label \
      FROM address_entries ae \
      WHERE ae.archived_at IS NULL \
        AND EXISTS ( \
          SELECT 1 FROM postcard_receipts r \
          WHERE r.address_entry_id = ae.id \
            AND r.deleted_at IS NULL \
            AND r.category = 'nenga' \
            AND r.receipt_year = ? \
        ) \
        AND NOT EXISTS ( \
          SELECT 1 FROM postcard_sends s \
          WHERE s.address_entry_id = ae.id \
            AND s.deleted_at IS NULL \
            AND s.postcard_type = 'nenga' \
            AND s.send_year = ? \
        ) \
      ORDER BY \
        COALESCE(ae.primary_kana_last, ae.primary_last) ASC, \
        COALESCE(ae.primary_kana_first, ae.primary_first) ASC, \
        ae.id ASC";
    let rows = sqlx::query(sql)
      .bind(previous_year)
      .bind(nenga_year)
      .bind(nenga_year)
      .fetch_all(&self.pool)
      .await?;
    if rows.is_empty() {
      return Ok(Vec::new());
    }

    let mut extras: HashMap<String, (bool, Option<String>)> = HashMap::with_capacity(rows.len());
    for row in &rows {
      let id: String = row.get("id");
      let previous_year_mochu = row.get::<i64, _>("previous_year_mochu") != 0;
      let sender_label: Option<String> = row.get("sender_label");
      extras.insert(id, (previous_year_mochu, sender_label));
    }

    let entries = build_entries_with_co_recipients(rows, &self.pool).await?;
    let mut result = Vec::with_capacity(entries.len());
    for entry in entries {
      let id = entry.id().as_uuid().to_string();
      let (previous_year_mochu, sender_label) = extras.remove(&id).unwrap_or((false, None));
      result.push(UnsentNengaFromReceiptRow {
        entry,
        previous_year_mochu,
        sender_label,
      });
    }
    Ok(result)
  }

  async fn enable_nenga_send_targets(
    &self,
    ids: &[String],
    updated_at: &str,
  ) -> Result<i64, AddressRepositoryError> {
    if ids.is_empty() {
      return Ok(0);
    }

    let mut tx = self.pool.begin().await?;
    let mut updated: i64 = 0;
    const IN_CHUNK_SIZE: usize = 100;
    for chunk in ids.chunks(IN_CHUNK_SIZE) {
      let placeholders = std::iter::repeat_n("?", chunk.len())
        .collect::<Vec<_>>()
        .join(",");
      let sql = format!(
        "UPDATE address_entries \
         SET nenga_send_target = 1, updated_at = ? \
         WHERE archived_at IS NULL \
           AND nenga_send_target = 0 \
           AND id IN ({placeholders})"
      );
      let mut q = sqlx::query(&sql).bind(updated_at);
      for id in chunk {
        q = q.bind(id);
      }
      let result = q.execute(&mut *tx).await?;
      updated += i64::try_from(result.rows_affected()).unwrap_or(i64::MAX);
    }
    tx.commit().await?;
    Ok(updated)
  }
}

pub(crate) async fn build_entries_with_co_recipients(
  rows: Vec<sqlx::sqlite::SqliteRow>,
  pool: &SqlitePool,
) -> Result<Vec<AddressEntry>, AddressRepositoryError> {
  if rows.is_empty() {
    return Ok(Vec::new());
  }

  let mut entry_rows = Vec::with_capacity(rows.len());
  let mut ids: Vec<String> = Vec::with_capacity(rows.len());
  for row in rows {
    let id: String = row.get("id");
    ids.push(id.clone());
    entry_rows.push(db_address_entry_row_from(&row));
  }

  // 連名を一括取得（IN 句のバインド数上限を避けるためチャンク分割）。
  const IN_CHUNK_SIZE: usize = 100;
  let mut grouped: HashMap<String, Vec<DbCoRecipientRow>> = HashMap::new();

  for chunk in ids.chunks(IN_CHUNK_SIZE) {
    let placeholders = chunk
      .iter()
      .enumerate()
      .map(|(i, _)| format!("?{}", i + 1))
      .collect::<Vec<_>>()
      .join(",");

    let sql = format!(
      r#"
        SELECT
          id,
          address_entry_id,
          order_index,
          last,
          first,
          kana_last,
          kana_first,
          created_at,
          updated_at
        FROM address_co_recipients
        WHERE address_entry_id IN ({})
        ORDER BY address_entry_id, order_index
      "#,
      placeholders
    );

    let mut q = sqlx::query(&sql);
    for id in chunk {
      q = q.bind(id);
    }

    let co_rows_raw = q.fetch_all(pool).await?;
    for r in co_rows_raw {
      let entry_id: String = r.get("address_entry_id");
      let row = DbCoRecipientRow {
        id: r.get("id"),
        address_entry_id: entry_id.clone(),
        order_index: r.get("order_index"),
        last: r.get("last"),
        first: r.get("first"),
        kana_last: r.get("kana_last"),
        kana_first: r.get("kana_first"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
      };
      grouped.entry(entry_id).or_default().push(row);
    }
  }

  let mut result = Vec::with_capacity(entry_rows.len());
  for er in entry_rows {
    let co = grouped.remove(&er.id).unwrap_or_default();
    let entry = er.into_domain(co)?;
    result.push(entry);
  }

  Ok(result)
}

