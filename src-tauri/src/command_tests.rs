#[cfg(test)]
mod tests {
  use sqlx::SqlitePool;
  use sqlx::Row;
  use uuid::Uuid;

  use crate::domain::sender::sender_entry_repository::SenderEntryRepository;
  use crate::infrastructure::sender::sqlx_sender_entry_repository::SqlxSenderEntryRepository;

  use crate::domain::print::postcard_send::PostcardSend;
  use crate::{
    build_address_print_snapshot_impl, build_sender_print_snapshot_impl,
    create_postcard_receipt_impl, create_postcard_receipts_batch_impl,
    create_postcard_sends_batch_impl,
    create_postcard_sends_manual_batch_impl, create_sender_entry_impl, delete_postcard_receipt_impl,
    delete_postcard_send_impl, filter_active_address_entry_ids_impl, get_postcard_receipt_impl,
    get_postcard_send_impl, list_mochu_receipt_address_entry_ids_impl,
    list_nenga_send_excluded_address_entry_ids_impl, list_nenga_target_review_impl,
    disable_nenga_send_targets_impl, enable_nenga_send_targets_impl,
    list_unsent_nenga_from_receipts_impl,
    list_print_layout_preferences_impl, list_postcard_send_years_impl,
    list_sender_linked_addresses_impl, resolve_print_job_items_impl,
    save_print_layout_preferences_impl, search_postcard_receipts_impl, search_postcard_sends_impl,
    search_send_status_impl, set_sender_for_address_entry_impl, update_postcard_receipt_impl,
    update_postcard_send_impl, update_sender_entry_impl, update_sender_entry_links_impl, AddressDto,
    AddressPrintSnapshotDto, CreatePostcardReceiptsBatchInput, CreatePostcardSendItemDto,
    CreatePostcardSendsBatchInput, CreatePostcardSendsManualBatchInput,
    CreatePostcardSendsManualItemDto, PersonNameDto, PostcardReceiptDtoInput,
    PrintLayoutPreferenceDto, SenderEntryDtoInput, SenderPrintSnapshotDto, UpdatePostcardSendInput,
  };

  async fn setup_pool() -> SqlitePool {
    use std::path::PathBuf;
    let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
    let migrations_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("migrations");
    let migrator = sqlx::migrate::Migrator::new(migrations_path)
      .await
      .expect("migrations dir");
    migrator.run(&pool).await.unwrap();
    pool
  }

  async fn insert_address_entry(pool: &SqlitePool, id: Uuid, archived: bool) {
    let now = chrono::Utc::now().to_rfc3339();
    let archived_at: Option<&str> = if archived { Some(now.as_str()) } else { None };
    sqlx::query(
      r#"
        INSERT INTO address_entries (
          id, primary_last, primary_first, primary_kana_last, primary_kana_first,
          honorific, postal_code, prefecture, city, street, building, memo, archived_at, created_at, updated_at
        )
        VALUES (?, '佐藤', '一郎', NULL, NULL, '様', '1234567', '東京都', '千代田区', '1-1-1', NULL, NULL, ?, ?, ?)
      "#,
    )
    .bind(id.to_string())
    .bind(archived_at)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await
    .unwrap();
  }

  async fn fetch_sender_id_by_label(pool: &SqlitePool, label: &str) -> String {
    let row = sqlx::query(
      r#"
        SELECT id
        FROM sender_entries
        WHERE archived_at IS NULL AND label = ?
        LIMIT 1
      "#,
    )
    .bind(label)
    .fetch_one(pool)
    .await
    .unwrap();
    row.get::<String, _>("id")
  }

  fn sample_sender_dto(label: &str) -> SenderEntryDtoInput {
    SenderEntryDtoInput {
      label: label.to_string(),
      primary_name: PersonNameDto {
        last: "山田".to_string(),
        first: "太郎".to_string(),
        kana_last: None,
        kana_first: None,
      },
      co_recipients: vec![],
      postal_code: "1234567".to_string(),
      address: AddressDto {
        prefecture: "東京都".to_string(),
        city: "渋谷区".to_string(),
        street: "神南 1-1-1".to_string(),
        building: None,
      },
      phone_number: None,
    }
  }

  #[tokio::test]
  async fn create_sender_entry_duplicate_label_is_validation_error() {
    let pool = setup_pool().await;

    create_sender_entry_impl(&pool, sample_sender_dto("自宅"))
      .await
      .expect("first create should succeed");
    let err = create_sender_entry_impl(&pool, sample_sender_dto("自宅"))
      .await
      .expect_err("duplicate label should fail");

    assert!(err.contains("このラベルは既に使用されています"));
  }

  #[tokio::test]
  async fn create_sender_entry_detects_existing_active_label_in_db() {
    let pool = setup_pool().await;
    let now = chrono::Utc::now().to_rfc3339();
    let id = Uuid::new_v4().to_string();

    sqlx::query(
      r#"
        INSERT INTO sender_entries (
          id, label, primary_last, primary_first, primary_kana_last, primary_kana_first,
          postal_code, prefecture, city, street, building, phone_number, archived_at, created_at, updated_at
        )
        VALUES (?, '自宅', '山田', '太郎', NULL, NULL, '1234567', '東京都', '渋谷区', '神南 1-1-1', NULL, NULL, NULL, ?, ?)
      "#,
    )
    .bind(&id)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await
    .expect("seed active sender");

    let err = create_sender_entry_impl(&pool, sample_sender_dto("自宅"))
      .await
      .expect_err("duplicate active label should fail");

    assert!(err.contains("このラベルは既に使用されています"));
  }

  #[tokio::test]
  async fn sender_repository_duplicate_active_label_maps_to_duplicate_error() {
    use crate::domain::sender::sender_entry::SenderEntry;
    use crate::domain::sender::sender_entry_repository::SenderRepositoryError;

    let pool = setup_pool().await;
    let entry1 = SenderEntry::try_from(sample_sender_dto("自宅")).unwrap();
    let entry2 = SenderEntry::try_from(sample_sender_dto("自宅")).unwrap();
    let repo = SqlxSenderEntryRepository::new(pool);

    repo.create(&entry1).await.expect("first create");
    let err = repo
      .create(&entry2)
      .await
      .expect_err("unique index should reject duplicate active label");

    assert!(matches!(err, SenderRepositoryError::DuplicateActiveLabel));
  }

  #[tokio::test]
  async fn create_sender_entry_reuses_label_after_archive() {
    let pool = setup_pool().await;

    create_sender_entry_impl(&pool, sample_sender_dto("自宅"))
      .await
      .expect("first create should succeed");

    let sender_id = fetch_sender_id_by_label(&pool, "自宅").await;
    let repo = SqlxSenderEntryRepository::new(pool.clone());
    repo
      .archive(&crate::domain::sender::sender_entry::SenderEntryId::from_uuid(
        Uuid::parse_str(&sender_id).unwrap(),
      ))
      .await
      .expect("archive sender");

    create_sender_entry_impl(&pool, sample_sender_dto("自宅"))
      .await
      .expect("archived label should be reusable");
  }

  #[tokio::test]
  async fn update_sender_entry_duplicate_label_is_validation_error() {
    let pool = setup_pool().await;

    create_sender_entry_impl(&pool, sample_sender_dto("A"))
      .await
      .expect("create A");
    create_sender_entry_impl(&pool, sample_sender_dto("B"))
      .await
      .expect("create B");

    let b_id = fetch_sender_id_by_label(&pool, "B").await;
    let err = update_sender_entry_impl(&pool, b_id, sample_sender_dto("A"))
      .await
      .expect_err("should fail due to duplicated label");
    assert!(err.contains("このラベルは既に使用されています"));
  }

  #[tokio::test]
  async fn update_sender_entry_links_sender_not_found_is_validation_error() {
    let pool = setup_pool().await;
    let sender_id = Uuid::new_v4().to_string();
    let err = update_sender_entry_links_impl(&pool, sender_id, vec![])
      .await
      .expect_err("missing sender should fail");
    assert!(err.contains("sender entry not found"));
  }

  #[tokio::test]
  async fn update_sender_entry_links_address_not_found_is_validation_error() {
    let pool = setup_pool().await;
    create_sender_entry_impl(&pool, sample_sender_dto("会社"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "会社").await;

    let bad_address_id = Uuid::new_v4().to_string();
    let err = update_sender_entry_links_impl(&pool, sender_id, vec![bad_address_id])
      .await
      .expect_err("missing address should fail");
    assert!(err.contains("address entry not found"));
  }

  #[tokio::test]
  async fn list_sender_linked_addresses_excludes_archived_addresses() {
    let pool = setup_pool().await;
    create_sender_entry_impl(&pool, sample_sender_dto("差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "差出人").await;

    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    update_sender_entry_links_impl(&pool, sender_id.clone(), vec![address_id.to_string()])
      .await
      .expect("link address");

    let linked = list_sender_linked_addresses_impl(&pool, sender_id.clone())
      .await
      .expect("list linked addresses");
    assert_eq!(linked.len(), 1);

    let now = chrono::Utc::now().to_rfc3339();
    sqlx::query("UPDATE address_entries SET archived_at = ? WHERE id = ?")
      .bind(&now)
      .bind(address_id.to_string())
      .execute(&pool)
      .await
      .unwrap();

    let linked = list_sender_linked_addresses_impl(&pool, sender_id)
      .await
      .expect("list linked addresses after archive");
    assert!(linked.is_empty());
  }

  #[tokio::test]
  async fn list_sender_linked_addresses_validates_sender_existence_and_archived() {
    let pool = setup_pool().await;

    let err = list_sender_linked_addresses_impl(&pool, Uuid::new_v4().to_string())
      .await
      .expect_err("missing sender should fail");
    assert!(err.contains("sender entry not found"));

    create_sender_entry_impl(&pool, sample_sender_dto("S"))
      .await
      .expect("create sender S");
    let sender_id = fetch_sender_id_by_label(&pool, "S").await;
    let repo = SqlxSenderEntryRepository::new(pool.clone());
    repo
      .archive(&crate::domain::sender::sender_entry::SenderEntryId::from_uuid(
        Uuid::parse_str(&sender_id).unwrap(),
      ))
      .await
      .unwrap();

    let err = list_sender_linked_addresses_impl(&pool, sender_id)
      .await
      .expect_err("archived sender should fail");
    assert!(err.contains("sender entry is archived"));
  }

  #[tokio::test]
  async fn set_sender_for_address_entry_validates_address_and_sender_existence_and_archived() {
    let pool = setup_pool().await;

    // missing address
    let err = set_sender_for_address_entry_impl(
      &pool,
      Uuid::new_v4().to_string(),
      Some(Uuid::new_v4().to_string()),
    )
    .await
    .expect_err("missing address should fail");
    assert!(err.contains("address entry not found"));

    // existing address, missing sender
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    let err = set_sender_for_address_entry_impl(
      &pool,
      address_id.to_string(),
      Some(Uuid::new_v4().to_string()),
    )
    .await
    .expect_err("missing sender should fail");
    assert!(err.contains("sender entry not found"));

    // archived sender
    create_sender_entry_impl(&pool, sample_sender_dto("S"))
      .await
      .expect("create sender S");
    let sender_id = fetch_sender_id_by_label(&pool, "S").await;
    let repo = SqlxSenderEntryRepository::new(pool.clone());
    repo
      .archive(&crate::domain::sender::sender_entry::SenderEntryId::from_uuid(
        Uuid::parse_str(&sender_id).unwrap(),
      ))
      .await
      .unwrap();

    let err = set_sender_for_address_entry_impl(&pool, address_id.to_string(), Some(sender_id))
      .await
      .expect_err("archived sender should fail");
    assert!(err.contains("sender entry is archived"));

    // archived address
    let archived_address_id = Uuid::new_v4();
    insert_address_entry(&pool, archived_address_id, true).await;
    let err = set_sender_for_address_entry_impl(&pool, archived_address_id.to_string(), None)
      .await
      .expect_err("archived address should fail");
    assert!(err.contains("address entry is archived"));
  }

  fn sample_receipt_dto(
    received_at: &str,
    address_entry_id: Option<String>,
    sender_display_name: Option<String>,
  ) -> PostcardReceiptDtoInput {
    PostcardReceiptDtoInput {
      address_entry_id,
      sender_display_name,
      received_at: received_at.to_string(),
      category: "nenga".to_string(),
      memo: None,
    }
  }

  async fn update_receipt(
    pool: &SqlitePool,
    id: String,
    dto: PostcardReceiptDtoInput,
  ) -> Result<(), String> {
    let current = get_postcard_receipt_impl(pool, id.clone()).await?;
    update_postcard_receipt_impl(pool, id, dto, current.updated_at).await
  }

  // postcard command rejection 文字列（フロントの KNOWN_ERROR_MESSAGES と一致させる）
  const RECEIPT_FUTURE_DATE_MESSAGE: &str = "受取日に未来の日付は指定できません。";
  const RECEIPT_SENDER_DISPLAY_NAME_REQUIRED_MESSAGE: &str = "送り主の表示名を入力してください。";
  const RECEIPT_NOT_FOUND_MESSAGE: &str = "postcard receipt not found";
  const RECEIPT_CONFLICT_MESSAGE: &str =
    "他の操作で更新済みです。画面を再読み込みしてから再度保存してください。";
  const ADDRESS_ENTRY_NOT_FOUND_MESSAGE: &str = "address entry not found";
  const ADDRESS_ENTRY_ARCHIVED_MESSAGE: &str = "address entry is archived";

  #[tokio::test]
  async fn create_postcard_receipt_requires_sender_display_name_when_unlinked() {
    let pool = setup_pool().await;
    let err = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", None, None),
    )
    .await
    .expect_err("unlinked without display name should fail");
    assert_eq!(err, RECEIPT_SENDER_DISPLAY_NAME_REQUIRED_MESSAGE);
  }

  #[tokio::test]
  async fn create_postcard_receipt_allows_local_today() {
    let pool = setup_pool().await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto(&today, None, Some("田中家".to_string())),
    )
    .await
    .expect("local today must be allowed");
    let got = get_postcard_receipt_impl(&pool, id).await.expect("get receipt");
    assert_eq!(got.received_at, today);
  }

  #[tokio::test]
  async fn create_postcard_receipts_batch_creates_n_and_rejects_empty_duplicate() {
    let pool = setup_pool().await;
    let a1 = Uuid::new_v4();
    let a2 = Uuid::new_v4();
    insert_address_entry(&pool, a1, false).await;
    insert_address_entry(&pool, a2, false).await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();

    let empty_err = create_postcard_receipts_batch_impl(
      &pool,
      CreatePostcardReceiptsBatchInput {
        address_entry_ids: vec![],
        received_at: today.clone(),
        category: "nenga".to_string(),
        memo: None,
      },
    )
    .await
    .expect_err("empty batch");
    assert!(empty_err.contains("1 件以上"));

    let dup_err = create_postcard_receipts_batch_impl(
      &pool,
      CreatePostcardReceiptsBatchInput {
        address_entry_ids: vec![a1.to_string(), a1.to_string()],
        received_at: today.clone(),
        category: "nenga".to_string(),
        memo: None,
      },
    )
    .await
    .expect_err("duplicate ids");
    assert!(dup_err.contains("重複"));

    let ids = create_postcard_receipts_batch_impl(
      &pool,
      CreatePostcardReceiptsBatchInput {
        address_entry_ids: vec![a1.to_string(), a2.to_string()],
        received_at: today,
        category: "nenga".to_string(),
        memo: Some("batch".to_string()),
      },
    )
    .await
    .expect("batch create");
    assert_eq!(ids.len(), 2);

    let count: i64 =
      sqlx::query_scalar("SELECT COUNT(*) FROM postcard_receipts WHERE deleted_at IS NULL")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 2);
  }

  #[tokio::test]
  async fn create_postcard_receipts_batch_rolls_back_when_mid_item_rejected() {
    let pool = setup_pool().await;
    let active = Uuid::new_v4();
    let archived = Uuid::new_v4();
    insert_address_entry(&pool, active, false).await;
    insert_address_entry(&pool, archived, true).await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();

    let err = create_postcard_receipts_batch_impl(
      &pool,
      CreatePostcardReceiptsBatchInput {
        address_entry_ids: vec![active.to_string(), archived.to_string()],
        received_at: today,
        category: "nenga".to_string(),
        memo: None,
      },
    )
    .await
    .expect_err("archived address should fail whole batch");
    assert!(err.contains("archived") || err.contains("ADDRESS") || err.contains("失敗") || !err.is_empty());

    let count: i64 =
      sqlx::query_scalar("SELECT COUNT(*) FROM postcard_receipts WHERE deleted_at IS NULL")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 0, "partial insert must not remain");
  }

  #[tokio::test]
  async fn list_mochu_receipt_address_entry_ids_returns_distinct_active() {
    let pool = setup_pool().await;
    let a1 = Uuid::new_v4();
    let a2 = Uuid::new_v4();
    insert_address_entry(&pool, a1, false).await;
    insert_address_entry(&pool, a2, false).await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();

    create_postcard_receipts_batch_impl(
      &pool,
      CreatePostcardReceiptsBatchInput {
        address_entry_ids: vec![a1.to_string(), a2.to_string()],
        received_at: today,
        category: "mochu".to_string(),
        memo: None,
      },
    )
    .await
    .expect("mochu batch");

    // receipt_year = calendar year of received_at
    let year = chrono::Datelike::year(&chrono::Local::now().date_naive());
    let ids = list_mochu_receipt_address_entry_ids_impl(&pool, year)
      .await
      .expect("list mochu");
    let set: std::collections::HashSet<_> = ids.into_iter().collect();
    assert!(set.contains(&a1.to_string()));
    assert!(set.contains(&a2.to_string()));
  }

  #[tokio::test]
  async fn create_postcard_sends_batch_rejects_mochu_address_for_nenga() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("喪中拒否差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "喪中拒否差出人").await;

    // 送付年 2026 の前シーズン（receipt_year=2025）喪中
    create_postcard_receipts_batch_impl(
      &pool,
      CreatePostcardReceiptsBatchInput {
        address_entry_ids: vec![address_id.to_string()],
        received_at: "2025-01-15".to_string(),
        category: "mochu".to_string(),
        memo: None,
      },
    )
    .await
    .expect("mochu receipt");

    let err = create_postcard_sends_batch_impl(
      &pool,
      CreatePostcardSendsBatchInput {
        print_job_id: Uuid::new_v4().to_string(),
        postcard_type: "nenga".to_string(),
        items: vec![CreatePostcardSendItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: sender_id.clone(),
          address_snapshot: sample_address_snapshot(&address_id.to_string()),
          sender_snapshot: sample_sender_snapshot(&sender_id),
        }],
      },
      // 2025-12-01 → send_year=2026 → mochu 参照年=2025
      chrono::NaiveDate::from_ymd_opt(2025, 12, 1).unwrap(),
    )
    .await
    .expect_err("mochu address must be rejected");
    assert!(err.contains("喪中"));
  }

  #[tokio::test]
  async fn create_postcard_receipt_rejects_future_received_date() {
    let pool = setup_pool().await;
    // 日付跨ぎフレーク回避のため十分遠い固定未来日を使う
    let far_future = "2099-12-31";
    let err = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto(far_future, None, Some("田中家".to_string())),
    )
    .await
    .expect_err("far future date should fail");
    assert_eq!(err, RECEIPT_FUTURE_DATE_MESSAGE);
  }

  #[tokio::test]
  async fn update_postcard_receipt_rejects_local_tomorrow() {
    let pool = setup_pool().await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto(&today, None, Some("田中家".to_string())),
    )
    .await
    .expect("create receipt");

    let far_future = "2099-12-31";
    let err = update_receipt(
      &pool,
      id,
      sample_receipt_dto(far_future, None, Some("田中家".to_string())),
    )
    .await
    .expect_err("update with far future date should fail");
    assert_eq!(err, RECEIPT_FUTURE_DATE_MESSAGE);
  }

  #[tokio::test]
  async fn update_postcard_receipt_allows_memo_change_when_received_at_looks_future() {
    let pool = setup_pool().await;
    // DB 直挿入の「未来に見える日」も固定遠未来で境界フレークを避ける
    let future_looking = "2099-06-01";
    let further_future = "2099-12-31";
    let id = Uuid::new_v4();
    let now = chrono::Utc::now().to_rfc3339();
    sqlx::query(
      r#"
        INSERT INTO postcard_receipts (
          id, address_entry_id, sender_display_name, received_at, receipt_year, category, memo,
          deleted_at, created_at, updated_at
        ) VALUES (?, NULL, ?, ?, 2099, 'nenga', NULL, NULL, ?, ?)
      "#,
    )
    .bind(id.to_string())
    .bind("未来見え")
    .bind(future_looking)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await
    .unwrap();

    let mut dto = sample_receipt_dto(future_looking, None, Some("未来見え".to_string()));
    dto.memo = Some("メモのみ".to_string());
    update_receipt(&pool, id.to_string(), dto)
      .await
      .expect("memo-only update with unchanged future-looking date must succeed");

    let err = update_receipt(
      &pool,
      id.to_string(),
      sample_receipt_dto(further_future, None, Some("未来見え".to_string())),
    )
    .await
    .expect_err("moving further into the future must fail");
    assert_eq!(err, RECEIPT_FUTURE_DATE_MESSAGE);
  }

  #[tokio::test]
  async fn search_postcard_receipts_excludes_deleted_rows() {
    let pool = setup_pool().await;
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", None, Some("検索対象".to_string())),
    )
    .await
    .expect("create");

    let before = search_postcard_receipts_impl(
      &pool,
      Some("検索対象".to_string()),
      None,
      None,
      None,
      Some(20),
      Some(0),
      None,
    )
    .await
    .expect("search before delete");
    assert_eq!(before.total, 1);

    delete_postcard_receipt_impl(&pool, id)
      .await
      .expect("delete");

    let after = search_postcard_receipts_impl(
      &pool,
      Some("検索対象".to_string()),
      None,
      None,
      None,
      Some(20),
      Some(0),
      None,
    )
    .await
    .expect("search after delete");
    assert_eq!(after.total, 0);
    assert!(after.items.is_empty());
  }

  #[tokio::test]
  async fn update_postcard_receipt_rejects_stale_expected_updated_at() {
    let pool = setup_pool().await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto(&today, None, Some("同時編集".to_string())),
    )
    .await
    .expect("create receipt");

    let loaded = get_postcard_receipt_impl(&pool, id.clone())
      .await
      .expect("get receipt");
    let stale_updated_at = loaded.updated_at.clone();

    let mut first = sample_receipt_dto(&today, None, Some("同時編集".to_string()));
    first.category = "mochu".to_string();
    update_postcard_receipt_impl(&pool, id.clone(), first, stale_updated_at.clone())
      .await
      .expect("first update succeeds");

    let mut second = sample_receipt_dto(&today, None, Some("同時編集".to_string()));
    second.memo = Some("後勝ちメモ".to_string());
    let err = update_postcard_receipt_impl(&pool, id.clone(), second, stale_updated_at)
      .await
      .expect_err("stale update must conflict");
    assert_eq!(err, RECEIPT_CONFLICT_MESSAGE);

    let got = get_postcard_receipt_impl(&pool, id).await.expect("get receipt");
    assert_eq!(got.category, "mochu");
    assert!(got.memo.is_none());
  }

  #[tokio::test]
  async fn create_postcard_receipt_rejects_archived_address_entry() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, true).await;

    let err = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", Some(address_id.to_string()), None),
    )
    .await
    .expect_err("archived address should fail");
    assert_eq!(err, ADDRESS_ENTRY_ARCHIVED_MESSAGE);
  }

  #[tokio::test]
  async fn update_postcard_receipt_rejects_missing_address_entry() {
    let pool = setup_pool().await;
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", None, Some("田中家".to_string())),
    )
    .await
    .expect("create receipt");

    let err = update_receipt(
      &pool,
      id,
      sample_receipt_dto("2025-01-03", Some(Uuid::new_v4().to_string()), None),
    )
    .await
    .expect_err("missing address should fail");
    assert_eq!(err, ADDRESS_ENTRY_NOT_FOUND_MESSAGE);
  }

  #[tokio::test]
  async fn update_postcard_receipt_allows_existing_archived_address_entry() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;

    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", Some(address_id.to_string()), None),
    )
    .await
    .expect("create receipt");

    sqlx::query("UPDATE address_entries SET archived_at = ? WHERE id = ?")
      .bind(chrono::Utc::now().to_rfc3339())
      .bind(address_id.to_string())
      .execute(&pool)
      .await
      .expect("archive address");

    let mut dto = sample_receipt_dto("2025-01-04", Some(address_id.to_string()), None);
    dto.memo = Some("メモ更新".to_string());
    update_receipt(&pool, id.clone(), dto)
      .await
      .expect("update with same archived address should succeed");

    let got = get_postcard_receipt_impl(&pool, id)
      .await
      .expect("get receipt");
    assert_eq!(got.received_at, "2025-01-04");
    assert_eq!(got.memo.as_deref(), Some("メモ更新"));
    assert_eq!(got.address_entry_id.as_deref(), Some(address_id.to_string().as_str()));
    assert_eq!(got.address_entry_archived, Some(true));
  }

  #[tokio::test]
  async fn update_postcard_receipt_rejects_switching_to_archived_address_entry() {
    let pool = setup_pool().await;
    let active_id = Uuid::new_v4();
    let archived_id = Uuid::new_v4();
    insert_address_entry(&pool, active_id, false).await;
    insert_address_entry(&pool, archived_id, true).await;

    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", Some(active_id.to_string()), None),
    )
    .await
    .expect("create receipt");

    let err = update_receipt(
      &pool,
      id,
      sample_receipt_dto("2025-01-03", Some(archived_id.to_string()), None),
    )
    .await
    .expect_err("switching to archived address should fail");
    assert_eq!(err, ADDRESS_ENTRY_ARCHIVED_MESSAGE);
  }

  #[tokio::test]
  async fn update_postcard_receipt_rejects_after_delete() {
    let pool = setup_pool().await;
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto(&today, None, Some("削除競合".to_string())),
    )
    .await
    .expect("create receipt");

    delete_postcard_receipt_impl(&pool, id.clone())
      .await
      .expect("delete receipt");

    let err = update_postcard_receipt_impl(
      &pool,
      id,
      sample_receipt_dto(&today, None, Some("更新しようとする".to_string())),
      chrono::Utc::now().to_rfc3339(),
    )
    .await
    .expect_err("update after delete should fail");
    assert_eq!(err, RECEIPT_NOT_FOUND_MESSAGE);
  }

  #[tokio::test]
  async fn delete_postcard_receipt_makes_get_fail() {
    let pool = setup_pool().await;
    let id = create_postcard_receipt_impl(
      &pool,
      sample_receipt_dto("2025-01-03", None, Some("削除テスト".to_string())),
    )
    .await
    .expect("create receipt");

    delete_postcard_receipt_impl(&pool, id.clone())
      .await
      .expect("delete receipt");

    let err = get_postcard_receipt_impl(&pool, id)
      .await
      .expect_err("deleted receipt should not be returned");
    assert_eq!(err, RECEIPT_NOT_FOUND_MESSAGE);
  }

  // ---------------------------------------------------------------------------
  // Print (TOP-28)
  // ---------------------------------------------------------------------------

  fn sample_address_snapshot(address_entry_id: &str) -> AddressPrintSnapshotDto {
    AddressPrintSnapshotDto {
      address_entry_id: address_entry_id.to_string(),
      postal_code: "1234567".to_string(),
      address_line1: "東京都千代田区".to_string(),
      address_line2: "1-1-1".to_string(),
      address_line3: String::new(),
      primary_last: "佐藤".to_string(),
      primary_first: "一郎".to_string(),
      co_recipients: vec![],
      honorific_print: "様".to_string(),
    }
  }

  fn sample_sender_snapshot(sender_entry_id: &str) -> SenderPrintSnapshotDto {
    SenderPrintSnapshotDto {
      sender_entry_id: sender_entry_id.to_string(),
      postal_code: "1234567".to_string(),
      address_line1: "東京都渋谷区".to_string(),
      address_line2: "神南 1-1-1".to_string(),
      address_line3: String::new(),
      primary_last: "山田".to_string(),
      primary_first: "太郎".to_string(),
      co_recipients: vec![],
    }
  }

  #[tokio::test]
  async fn filter_active_address_entry_ids_keeps_order_and_drops_archived_invalid() {
    let pool = setup_pool().await;
    let id_a = Uuid::new_v4();
    let id_b = Uuid::new_v4();
    let id_c = Uuid::new_v4();
    insert_address_entry(&pool, id_a, false).await;
    insert_address_entry(&pool, id_b, false).await;
    insert_address_entry(&pool, id_c, true).await;

    let result = filter_active_address_entry_ids_impl(
      &pool,
      vec![
        id_b.to_string(),
        "not-a-uuid".to_string(),
        id_c.to_string(),
        id_a.to_string(),
      ],
    )
    .await
    .expect("filter should succeed");

    assert_eq!(result, vec![id_b.to_string(), id_a.to_string()]);
  }

  #[tokio::test]
  async fn filter_active_address_entry_ids_empty_ok() {
    let pool = setup_pool().await;
    let result = filter_active_address_entry_ids_impl(&pool, vec![])
      .await
      .expect("empty input should succeed");
    assert!(result.is_empty());
  }

  #[tokio::test]
  async fn resolve_print_job_items_success_with_linked_sender() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("印刷差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "印刷差出人").await;
    set_sender_for_address_entry_impl(&pool, address_id.to_string(), Some(sender_id))
      .await
      .expect("link sender");

    let result = resolve_print_job_items_impl(&pool, vec![address_id.to_string()])
      .await
      .expect("resolve should succeed");

    assert_eq!(result.items.len(), 1);
    assert!(result.excluded.is_empty());
    assert_eq!(result.items[0].address.address_entry_id, address_id.to_string());
  }

  #[tokio::test]
  async fn resolve_print_job_items_dedupes_duplicate_ids() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("重複ID差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "重複ID差出人").await;
    set_sender_for_address_entry_impl(&pool, address_id.to_string(), Some(sender_id))
      .await
      .expect("link sender");

    let id = address_id.to_string();
    let result = resolve_print_job_items_impl(&pool, vec![id.clone(), id])
      .await
      .expect("duplicate ids should not fail as not_found");

    assert_eq!(result.items.len(), 1);
    assert!(result.excluded.is_empty());
  }

  #[tokio::test]
  async fn resolve_print_job_items_excluded_includes_display_name() {
    let pool = setup_pool().await;
    let unlinked_id = Uuid::new_v4();
    insert_address_entry(&pool, unlinked_id, false).await;

    let result = resolve_print_job_items_impl(&pool, vec![unlinked_id.to_string()])
      .await
      .expect("unlinked should resolve with exclusion");

    assert!(result.items.is_empty());
    assert_eq!(result.excluded.len(), 1);
    assert_eq!(result.excluded[0].reason, "no_sender_link");
    assert_eq!(
      result.excluded[0].display_name.as_deref(),
      Some("佐藤 一郎")
    );
  }

  #[tokio::test]
  async fn resolve_print_job_items_excludes_unlinked_and_archived_sender() {
    let pool = setup_pool().await;

    let unlinked_id = Uuid::new_v4();
    insert_address_entry(&pool, unlinked_id, false).await;

    let archived_link_id = Uuid::new_v4();
    insert_address_entry(&pool, archived_link_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("アーカイブ差出人"))
      .await
      .expect("create archived sender");
    let archived_sender_id = fetch_sender_id_by_label(&pool, "アーカイブ差出人").await;
    set_sender_for_address_entry_impl(
      &pool,
      archived_link_id.to_string(),
      Some(archived_sender_id.clone()),
    )
    .await
    .expect("link archived sender");
    // リポジトリ archive はリンク削除するため、リンクを残したまま SQL で archived にする
    sqlx::query("UPDATE sender_entries SET archived_at = ? WHERE id = ?")
      .bind(chrono::Utc::now().to_rfc3339())
      .bind(&archived_sender_id)
      .execute(&pool)
      .await
      .unwrap();

    let good_id = Uuid::new_v4();
    insert_address_entry(&pool, good_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("有効差出人"))
      .await
      .expect("create good sender");
    let good_sender_id = fetch_sender_id_by_label(&pool, "有効差出人").await;
    set_sender_for_address_entry_impl(&pool, good_id.to_string(), Some(good_sender_id))
      .await
      .expect("link good sender");

    let result = resolve_print_job_items_impl(
      &pool,
      vec![
        unlinked_id.to_string(),
        archived_link_id.to_string(),
        good_id.to_string(),
      ],
    )
    .await
    .expect("resolve should succeed with exclusions");

    assert_eq!(result.items.len(), 1);
    assert_eq!(result.items[0].address.address_entry_id, good_id.to_string());
    assert_eq!(result.excluded.len(), 2);
    assert_eq!(result.excluded[0].address_entry_id, unlinked_id.to_string());
    assert_eq!(result.excluded[0].reason, "no_sender_link");
    assert_eq!(
      result.excluded[1].address_entry_id,
      archived_link_id.to_string()
    );
    assert_eq!(result.excluded[1].reason, "sender_archived");
  }

  #[tokio::test]
  async fn resolve_print_job_items_fails_on_archived_address_with_json() {
    let pool = setup_pool().await;
    let archived_id = Uuid::new_v4();
    insert_address_entry(&pool, archived_id, true).await;

    let err = resolve_print_job_items_impl(&pool, vec![archived_id.to_string()])
      .await
      .expect_err("archived address should fail");

    assert!(err.contains("ADDRESS_ENTRIES_INVALID"));
    assert!(err.contains("archived"));
  }

  #[tokio::test]
  async fn resolve_print_job_items_fails_on_not_found() {
    let pool = setup_pool().await;
    let missing_id = Uuid::new_v4().to_string();

    let err = resolve_print_job_items_impl(&pool, vec![missing_id])
      .await
      .expect_err("missing address should fail");

    assert!(err.contains("ADDRESS_ENTRIES_INVALID") || err.contains("not_found"));
    assert!(err.contains("not_found"));
  }

  #[tokio::test]
  async fn build_address_print_snapshot_errors_when_archived() {
    let pool = setup_pool().await;
    let archived_id = Uuid::new_v4();
    insert_address_entry(&pool, archived_id, true).await;

    let err = build_address_print_snapshot_impl(&pool, archived_id.to_string())
      .await
      .expect_err("archived address snapshot should fail");
    assert!(err.contains("archived"));
  }

  #[tokio::test]
  async fn build_sender_print_snapshot_errors_when_archived() {
    let pool = setup_pool().await;
    create_sender_entry_impl(&pool, sample_sender_dto("スナップショット差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "スナップショット差出人").await;
    sqlx::query("UPDATE sender_entries SET archived_at = ? WHERE id = ?")
      .bind(chrono::Utc::now().to_rfc3339())
      .bind(&sender_id)
      .execute(&pool)
      .await
      .unwrap();

    let err = build_sender_print_snapshot_impl(&pool, sender_id)
      .await
      .expect_err("archived sender snapshot should fail");
    assert!(err.contains("archived"));
  }

  #[tokio::test]
  async fn save_and_list_print_layout_preferences_roundtrip() {
    let pool = setup_pool().await;
    let offsets = vec![
      PrintLayoutPreferenceDto {
        layer_id: "recipient.postalCode".to_string(),
        offset_x_pt: 1.5,
        offset_y_pt: -2.0,
      },
      PrintLayoutPreferenceDto {
        layer_id: "sender.primaryLast".to_string(),
        offset_x_pt: 3.0,
        offset_y_pt: 4.25,
      },
    ];

    save_print_layout_preferences_impl(&pool, "nenga".to_string(), offsets.clone())
      .await
      .expect("save prefs");

    let listed = list_print_layout_preferences_impl(&pool, "nenga".to_string())
      .await
      .expect("list prefs");

    assert_eq!(listed.len(), 2);
    let postal = listed
      .iter()
      .find(|p| p.layer_id == "recipient.postalCode")
      .expect("postal layer");
    assert_eq!(postal.offset_x_pt, 1.5);
    assert_eq!(postal.offset_y_pt, -2.0);
    let sender_last = listed
      .iter()
      .find(|p| p.layer_id == "sender.primaryLast")
      .expect("sender last layer");
    assert_eq!(sender_last.offset_x_pt, 3.0);
    assert_eq!(sender_last.offset_y_pt, 4.25);

    let mochu = list_print_layout_preferences_impl(&pool, "mochu".to_string())
      .await
      .expect("list mochu prefs");
    assert!(mochu.is_empty());
  }

  #[tokio::test]
  async fn create_postcard_sends_batch_inserts_and_idempotent_on_retry() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("送付バッチ差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "送付バッチ差出人").await;

    let print_job_id = Uuid::new_v4().to_string();
    let input = CreatePostcardSendsBatchInput {
      print_job_id: print_job_id.clone(),
      postcard_type: "mochu".to_string(),
      items: vec![CreatePostcardSendItemDto {
        address_entry_id: address_id.to_string(),
        sender_entry_id: sender_id.clone(),
        address_snapshot: sample_address_snapshot(&address_id.to_string()),
        sender_snapshot: sample_sender_snapshot(&sender_id),
      }],
    };

    let first = create_postcard_sends_batch_impl(&pool, input.clone(), PostcardSend::local_today())
      .await
      .expect("first batch create");
    assert!(!first.skipped);
    let second = create_postcard_sends_batch_impl(&pool, input, PostcardSend::local_today())
      .await
      .expect("retry should be idempotent Ok");
    assert!(!second.skipped);

    let count: i64 = sqlx::query_scalar(
      "SELECT COUNT(*) FROM postcard_sends WHERE print_job_id = ? AND deleted_at IS NULL",
    )
    .bind(&print_job_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(count, 1);

    let sent_on: String =
      sqlx::query_scalar("SELECT sent_on FROM postcard_sends WHERE print_job_id = ?")
        .bind(&print_job_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();
    assert_eq!(sent_on, today);

    let source: String =
      sqlx::query_scalar("SELECT source FROM postcard_sends WHERE print_job_id = ?")
        .bind(&print_job_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(source, "print");
    let memo: Option<String> =
      sqlx::query_scalar("SELECT memo FROM postcard_sends WHERE print_job_id = ?")
        .bind(&print_job_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(memo.is_none());
  }

  #[tokio::test]
  async fn create_postcard_sends_batch_skips_nenga_outside_season() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("テスト印刷差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "テスト印刷差出人").await;

    let print_job_id = Uuid::new_v4().to_string();
    let input = CreatePostcardSendsBatchInput {
      print_job_id: print_job_id.clone(),
      postcard_type: "nenga".to_string(),
      items: vec![CreatePostcardSendItemDto {
        address_entry_id: address_id.to_string(),
        sender_entry_id: sender_id.clone(),
        address_snapshot: sample_address_snapshot(&address_id.to_string()),
        sender_snapshot: sample_sender_snapshot(&sender_id),
      }],
    };

    // 基準日を 6/15 に固定し、CI 実行日に依存せず skip を検証する
    let result = create_postcard_sends_batch_impl(
      &pool,
      input.clone(),
      chrono::NaiveDate::from_ymd_opt(2025, 6, 15).unwrap(),
    )
    .await
    .expect("out-of-season nenga should succeed as skip");
    assert!(result.skipped);
    assert_eq!(result.reason.as_deref(), Some("test_print"));
    let count: i64 = sqlx::query_scalar(
      "SELECT COUNT(*) FROM postcard_sends WHERE print_job_id = ? AND deleted_at IS NULL",
    )
    .bind(&print_job_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(count, 0);

    // シーズン内（12/1）では送付記録が作成される
    let in_season = create_postcard_sends_batch_impl(
      &pool,
      input,
      chrono::NaiveDate::from_ymd_opt(2025, 12, 1).unwrap(),
    )
    .await
    .expect("in-season nenga should create sends");
    assert!(!in_season.skipped);
    let count_in: i64 = sqlx::query_scalar(
      "SELECT COUNT(*) FROM postcard_sends WHERE print_job_id = ? AND deleted_at IS NULL",
    )
    .bind(&print_job_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(count_in, 1);
  }

  #[tokio::test]
  async fn create_postcard_sends_batch_dedupes_duplicate_address_in_same_batch() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("送付重複差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "送付重複差出人").await;

    let print_job_id = Uuid::new_v4().to_string();
    let item = CreatePostcardSendItemDto {
      address_entry_id: address_id.to_string(),
      sender_entry_id: sender_id.clone(),
      address_snapshot: sample_address_snapshot(&address_id.to_string()),
      sender_snapshot: sample_sender_snapshot(&sender_id),
    };
    let input = CreatePostcardSendsBatchInput {
      print_job_id: print_job_id.clone(),
      postcard_type: "mochu".to_string(),
      items: vec![item.clone(), item],
    };

    let result = create_postcard_sends_batch_impl(&pool, input, PostcardSend::local_today())
      .await
      .expect("duplicate address in batch should succeed after dedupe");
    assert!(!result.skipped);

    let count: i64 = sqlx::query_scalar(
      "SELECT COUNT(*) FROM postcard_sends WHERE print_job_id = ? AND deleted_at IS NULL",
    )
    .bind(&print_job_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(count, 1);
  }

  #[tokio::test]
  async fn save_print_layout_preferences_rejects_unknown_layer() {
    let pool = setup_pool().await;
    let offsets = vec![PrintLayoutPreferenceDto {
      layer_id: "not.a.real.layer".to_string(),
      offset_x_pt: 1.0,
      offset_y_pt: 2.0,
    }];
    let err = save_print_layout_preferences_impl(&pool, "nenga".to_string(), offsets)
      .await
      .expect_err("unknown layer should fail");
    assert!(err.contains("unknown layer_id") || err.contains("not.a.real.layer"));
  }

  #[tokio::test]
  async fn save_print_layout_preferences_rejects_non_finite_offset() {
    let pool = setup_pool().await;
    let offsets = vec![PrintLayoutPreferenceDto {
      layer_id: "recipient.postalCode".to_string(),
      offset_x_pt: f64::NAN,
      offset_y_pt: 0.0,
    }];
    let err = save_print_layout_preferences_impl(&pool, "nenga".to_string(), offsets)
      .await
      .expect_err("NaN offset should fail");
    assert!(err.contains("finite"));
  }

  #[tokio::test]
  async fn create_postcard_sends_manual_batch_creates_with_source_manual() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("手動送付差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "手動送付差出人").await;
    set_sender_for_address_entry_impl(&pool, address_id.to_string(), Some(sender_id.clone()))
      .await
      .expect("link sender");

    let result = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-05".to_string(),
        memo: Some("手入力メモ".to_string()),
        items: vec![CreatePostcardSendsManualItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: None,
        }],
      },
    )
    .await
    .expect("manual batch");

    assert_eq!(result.ids.len(), 1);
    let dto = get_postcard_send_impl(&pool, result.ids[0].clone())
      .await
      .expect("get");
    assert_eq!(dto.source, "manual");
    assert_eq!(dto.memo.as_deref(), Some("手入力メモ"));
    assert_eq!(dto.sent_on, "2026-01-05");
    assert_eq!(dto.sender_entry_id, sender_id);

    let years = list_postcard_send_years_impl(&pool).await.expect("years");
    assert!(years.contains(&2026));
  }

  #[tokio::test]
  async fn create_postcard_sends_manual_batch_rejects_duplicate_address() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("重複検証差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "重複検証差出人").await;

    let err = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-05".to_string(),
        memo: None,
        items: vec![
          CreatePostcardSendsManualItemDto {
            address_entry_id: address_id.to_string(),
            sender_entry_id: Some(sender_id.clone()),
          },
          CreatePostcardSendsManualItemDto {
            address_entry_id: address_id.to_string(),
            sender_entry_id: Some(sender_id),
          },
        ],
      },
    )
    .await
    .expect_err("duplicate address");
    assert!(err.contains("宛名が重複しています"));
  }

  #[tokio::test]
  async fn create_postcard_sends_manual_batch_conflict_is_not_idempotent() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("非冪等差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "非冪等差出人").await;

    let print_job_id = Uuid::new_v4();
    // 先に同一 (print_job_id, address) を印刷 batch 相当で入れる
    create_postcard_sends_batch_impl(
      &pool,
      CreatePostcardSendsBatchInput {
        print_job_id: print_job_id.to_string(),
        postcard_type: "mochu".to_string(),
        items: vec![CreatePostcardSendItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: sender_id.clone(),
          address_snapshot: sample_address_snapshot(&address_id.to_string()),
          sender_snapshot: sample_sender_snapshot(&sender_id),
        }],
      },
      PostcardSend::local_today(),
    )
    .await
    .expect("print seed");

    // 手動 batch はサーバ発行 UUID なので通常は衝突しない。
    // UNIQUE Conflict 非冪等は同一 print_job_id を強制できないため、
    // ここでは「再実行で別行が追加される」ことを確認する。
    let first = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-06".to_string(),
        memo: None,
        items: vec![CreatePostcardSendsManualItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: Some(sender_id.clone()),
        }],
      },
    )
    .await
    .expect("manual 1");
    let second = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-07".to_string(),
        memo: None,
        items: vec![CreatePostcardSendsManualItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: Some(sender_id),
        }],
      },
    )
    .await
    .expect("manual 2 creates new row");
    assert_ne!(first.ids[0], second.ids[0]);

    let status = search_send_status_impl(
      &pool,
      2026,
      Some("nenga".to_string()),
      "sent".to_string(),
      None,
      None,
      Some(20),
      Some(0),
    )
    .await
    .expect("status");
    assert!(status
      .items
      .iter()
      .any(|i| i.address_entry_id == address_id.to_string()));
  }

  #[tokio::test]
  async fn update_and_delete_postcard_send_roundtrip() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    create_sender_entry_impl(&pool, sample_sender_dto("更新削除差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "更新削除差出人").await;

    let created = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-05".to_string(),
        memo: None,
        items: vec![CreatePostcardSendsManualItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: Some(sender_id),
        }],
      },
    )
    .await
    .expect("create");
    let id = created.ids[0].clone();
    let before = get_postcard_send_impl(&pool, id.clone()).await.expect("get");

    update_postcard_send_impl(
      &pool,
      id.clone(),
      UpdatePostcardSendInput {
        sent_on: "2026-01-08".to_string(),
        postcard_type: "mochu".to_string(),
        memo: Some("更新メモ".to_string()),
        expected_updated_at: before.updated_at.clone(),
      },
    )
    .await
    .expect("update");

    let after = get_postcard_send_impl(&pool, id.clone()).await.expect("get after");
    assert_eq!(after.sent_on, "2026-01-08");
    assert_eq!(after.postcard_type, "mochu");
    assert_eq!(after.memo.as_deref(), Some("更新メモ"));

    let search = search_postcard_sends_impl(
      &pool,
      None,
      Some(2026),
      Some("mochu".to_string()),
      None,
      Some("manual".to_string()),
      None,
      Some(20),
      Some(0),
      Some("desc".to_string()),
    )
    .await
    .expect("search");
    assert_eq!(search.total, 1);

    delete_postcard_send_impl(&pool, id.clone())
      .await
      .expect("delete");
    let err = get_postcard_send_impl(&pool, id).await.expect_err("deleted");
    assert!(err.contains("postcard send not found"));
  }

  #[tokio::test]
  async fn create_postcard_sends_manual_batch_rejects_missing_sender_link() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;

    let err = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-05".to_string(),
        memo: None,
        items: vec![CreatePostcardSendsManualItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: None,
        }],
      },
    )
    .await
    .expect_err("no sender link");
    assert!(err.contains("差出人が紐づいていない宛名があります"));
  }

  #[tokio::test]
  async fn create_postcard_sends_manual_batch_rejects_over_200() {
    let pool = setup_pool().await;
    let items: Vec<_> = (0..201)
      .map(|_| CreatePostcardSendsManualItemDto {
        address_entry_id: Uuid::new_v4().to_string(),
        sender_entry_id: Some(Uuid::new_v4().to_string()),
      })
      .collect();

    let err = create_postcard_sends_manual_batch_impl(
      &pool,
      CreatePostcardSendsManualBatchInput {
        postcard_type: "nenga".to_string(),
        sent_on: "2026-01-05".to_string(),
        memo: None,
        items,
      },
    )
    .await
    .expect_err("too many");
    assert!(err.contains("items must not exceed 200"));
  }

  #[tokio::test]
  async fn search_postcard_sends_rejects_long_keyword() {
    let pool = setup_pool().await;
    let long = "あ".repeat(101);
    let err = search_postcard_sends_impl(
      &pool,
      Some(long),
      None,
      None,
      None,
      None,
      None,
      Some(20),
      Some(0),
      None,
    )
    .await
    .expect_err("keyword too long");
    assert!(err.contains("検索キーワードが長すぎます"));
  }

  #[tokio::test]
  async fn list_nenga_target_review_rejects_year_out_of_range() {
    let pool = setup_pool().await;
    let err = list_nenga_target_review_impl(&pool, 1899)
      .await
      .expect_err("year too small");
    assert_eq!(
      err,
      "年賀状年は 1900 から 2100 の範囲で指定してください。"
    );
    let err = list_nenga_target_review_impl(&pool, 2101)
      .await
      .expect_err("year too large");
    assert_eq!(
      err,
      "年賀状年は 1900 から 2100 の範囲で指定してください。"
    );
  }

  #[tokio::test]
  async fn list_nenga_target_review_rejects_more_than_2000_candidates() {
    let pool = setup_pool().await;
    let mut tx = pool.begin().await.unwrap();
    for _ in 0..2001 {
      let id = Uuid::new_v4();
      let now = chrono::Utc::now().to_rfc3339();
      sqlx::query(
        r#"
          INSERT INTO address_entries (
            id, primary_last, primary_first, primary_kana_last, primary_kana_first,
            honorific, postal_code, prefecture, city, street, building, memo,
            archived_at, created_at, updated_at
          )
          VALUES (?, '佐藤', '一郎', NULL, NULL, '様', '1234567', '東京都', '千代田区', '1-1-1', NULL, NULL, NULL, ?, ?)
        "#,
      )
      .bind(id.to_string())
      .bind(&now)
      .bind(&now)
      .execute(&mut *tx)
      .await
      .unwrap();
    }
    tx.commit().await.unwrap();

    let err = list_nenga_target_review_impl(&pool, 2026)
      .await
      .expect_err("too many candidates");
    assert_eq!(
      err,
      "候補が 2000 件を超えています。条件を確認してください。"
    );
  }

  #[tokio::test]
  async fn disable_nenga_send_targets_rejects_empty_and_skips_missing() {
    let pool = setup_pool().await;
    let empty = disable_nenga_send_targets_impl(&pool, vec![])
      .await
      .expect_err("empty");
    assert_eq!(empty, "更新する宛名を選択してください。");

    let too_many: Vec<String> = (0..2001).map(|_| Uuid::new_v4().to_string()).collect();
    let overflow = disable_nenga_send_targets_impl(&pool, too_many)
      .await
      .expect_err("too many ids");
    assert_eq!(overflow, "一度に更新できるのは 2000 件までです。");

    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    let result = disable_nenga_send_targets_impl(
      &pool,
      vec![
        address_id.to_string(),
        address_id.to_string(),
        "not-a-uuid".to_string(),
        Uuid::new_v4().to_string(),
      ],
    )
    .await
    .expect("disable");
    assert_eq!(result.updated_count, 1);
    assert_eq!(result.skipped_count, 2);

    let ids = list_nenga_send_excluded_address_entry_ids_impl(&pool)
      .await
      .expect("excluded");
    assert_eq!(ids, vec![address_id.to_string()]);
  }

  #[tokio::test]
  async fn create_postcard_sends_batch_rejects_nenga_target_excluded_in_season() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    sqlx::query("UPDATE address_entries SET nenga_send_target = 0 WHERE id = ?")
      .bind(address_id.to_string())
      .execute(&pool)
      .await
      .unwrap();
    create_sender_entry_impl(&pool, sample_sender_dto("対象外拒否差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "対象外拒否差出人").await;

    let err = create_postcard_sends_batch_impl(
      &pool,
      CreatePostcardSendsBatchInput {
        print_job_id: Uuid::new_v4().to_string(),
        postcard_type: "nenga".to_string(),
        items: vec![CreatePostcardSendItemDto {
          address_entry_id: address_id.to_string(),
          sender_entry_id: sender_id.clone(),
          address_snapshot: sample_address_snapshot(&address_id.to_string()),
          sender_snapshot: sample_sender_snapshot(&sender_id),
        }],
      },
      chrono::NaiveDate::from_ymd_opt(2025, 12, 1).unwrap(),
    )
    .await
    .expect_err("excluded address must be rejected");
    assert!(err.contains("年賀状送付対象外"));
  }

  #[tokio::test]
  async fn create_postcard_sends_batch_allows_excluded_for_mochu_and_skips_test_print() {
    let pool = setup_pool().await;
    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    sqlx::query("UPDATE address_entries SET nenga_send_target = 0 WHERE id = ?")
      .bind(address_id.to_string())
      .execute(&pool)
      .await
      .unwrap();
    create_sender_entry_impl(&pool, sample_sender_dto("対象外喪中差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "対象外喪中差出人").await;
    let item = || CreatePostcardSendItemDto {
      address_entry_id: address_id.to_string(),
      sender_entry_id: sender_id.clone(),
      address_snapshot: sample_address_snapshot(&address_id.to_string()),
      sender_snapshot: sample_sender_snapshot(&sender_id),
    };

    let mochu = create_postcard_sends_batch_impl(
      &pool,
      CreatePostcardSendsBatchInput {
        print_job_id: Uuid::new_v4().to_string(),
        postcard_type: "mochu".to_string(),
        items: vec![item()],
      },
      chrono::NaiveDate::from_ymd_opt(2025, 11, 1).unwrap(),
    )
    .await
    .expect("mochu ignores the flag");
    assert!(!mochu.skipped);

    let test_print = create_postcard_sends_batch_impl(
      &pool,
      CreatePostcardSendsBatchInput {
        print_job_id: Uuid::new_v4().to_string(),
        postcard_type: "nenga".to_string(),
        items: vec![item()],
      },
      chrono::NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(),
    )
    .await
    .expect("test print skips before the flag check");
    assert!(test_print.skipped);
  }

  async fn insert_nenga_receipt(pool: &SqlitePool, address_id: Uuid, year: i32) {
    let now = chrono::Utc::now().to_rfc3339();
    sqlx::query(
      r#"
        INSERT INTO postcard_receipts (
          id, address_entry_id, sender_display_name, received_at, category, memo,
          deleted_at, created_at, updated_at, receipt_year
        ) VALUES (?, ?, NULL, ?, 'nenga', NULL, NULL, ?, ?, ?)
      "#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(address_id.to_string())
    .bind(format!("{year}-01-03"))
    .bind(&now)
    .bind(&now)
    .bind(year)
    .execute(pool)
    .await
    .unwrap();
  }

  #[tokio::test]
  async fn list_unsent_nenga_from_receipts_rejects_test_print_and_lists_in_season() {
    let pool = setup_pool().await;
    let err = list_unsent_nenga_from_receipts_impl(
      &pool,
      chrono::NaiveDate::from_ymd_opt(2026, 6, 15).unwrap(),
    )
    .await
    .expect_err("test print");
    assert_eq!(
      err,
      "出し忘れ分の作成は、年賀状の送付年が決まる期間だけ使えます。"
    );

    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    insert_nenga_receipt(&pool, address_id, 2026).await;
    create_sender_entry_impl(&pool, sample_sender_dto("出し忘れ差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "出し忘れ差出人").await;
    set_sender_for_address_entry_impl(&pool, address_id.to_string(), Some(sender_id))
      .await
      .expect("link sender");

    let listed = list_unsent_nenga_from_receipts_impl(
      &pool,
      chrono::NaiveDate::from_ymd_opt(2026, 1, 10).unwrap(),
    )
    .await
    .expect("in season");
    assert_eq!(listed.year, 2026);
    assert_eq!(listed.items.len(), 1);
    assert_eq!(listed.items[0].id, address_id.to_string());
    assert_eq!(listed.items[0].sender_label.as_deref(), Some("出し忘れ差出人"));
  }

  #[tokio::test]
  async fn enable_nenga_send_targets_rejects_empty_and_skips_already_enabled() {
    let pool = setup_pool().await;
    let empty = enable_nenga_send_targets_impl(&pool, vec![])
      .await
      .expect_err("empty");
    assert_eq!(empty, "対象に戻す宛名を選択してください。");

    let too_many: Vec<String> = (0..2001).map(|_| Uuid::new_v4().to_string()).collect();
    let overflow = enable_nenga_send_targets_impl(&pool, too_many)
      .await
      .expect_err("too many ids");
    assert_eq!(overflow, "一度に更新できるのは 2000 件までです。");

    let address_id = Uuid::new_v4();
    insert_address_entry(&pool, address_id, false).await;
    disable_nenga_send_targets_impl(&pool, vec![address_id.to_string()])
      .await
      .expect("disable");
    let result = enable_nenga_send_targets_impl(
      &pool,
      vec![
        address_id.to_string(),
        address_id.to_string(),
        "not-a-uuid".to_string(),
        Uuid::new_v4().to_string(),
      ],
    )
    .await
    .expect("enable");
    assert_eq!(result.updated_count, 1);
    assert_eq!(result.skipped_count, 2);

    let skipped = enable_nenga_send_targets_impl(&pool, vec![address_id.to_string()])
      .await
      .expect("already enabled");
    assert_eq!(skipped.updated_count, 0);
    assert_eq!(skipped.skipped_count, 1);
  }

  #[tokio::test]
  async fn list_unsent_nenga_from_receipts_rejects_more_than_2000_creatable() {
    let pool = setup_pool().await;
    create_sender_entry_impl(&pool, sample_sender_dto("上限差出人"))
      .await
      .expect("create sender");
    let sender_id = fetch_sender_id_by_label(&pool, "上限差出人").await;
    let now = chrono::Utc::now().to_rfc3339();
    let mut tx = pool.begin().await.unwrap();
    for _ in 0..2001 {
      let id = Uuid::new_v4();
      sqlx::query(
        r#"
          INSERT INTO address_entries (
            id, primary_last, primary_first, honorific, postal_code,
            prefecture, city, street, created_at, updated_at
          ) VALUES (?, '上限', '太郎', '様', '1234567', '東京都', '千代田区', '1-1', ?, ?)
        "#,
      )
      .bind(id.to_string())
      .bind(&now)
      .bind(&now)
      .execute(&mut *tx)
      .await
      .unwrap();
      sqlx::query(
        r#"
          INSERT INTO postcard_receipts (
            id, address_entry_id, received_at, category, created_at, updated_at, receipt_year
          ) VALUES (?, ?, '2026-01-03', 'nenga', ?, ?, 2026)
        "#,
      )
      .bind(Uuid::new_v4().to_string())
      .bind(id.to_string())
      .bind(&now)
      .bind(&now)
      .execute(&mut *tx)
      .await
      .unwrap();
      sqlx::query(
        "INSERT INTO sender_address_links (id, sender_entry_id, address_entry_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(Uuid::new_v4().to_string())
      .bind(&sender_id)
      .bind(id.to_string())
      .bind(&now)
      .bind(&now)
      .execute(&mut *tx)
      .await
      .unwrap();
    }
    tx.commit().await.unwrap();

    let err = list_unsent_nenga_from_receipts_impl(
      &pool,
      chrono::NaiveDate::from_ymd_opt(2026, 1, 10).unwrap(),
    )
    .await
    .expect_err("too many creatable");
    assert_eq!(
      err,
      "作成できる候補が 2000 件を超えています。条件を確認してください。"
    );
  }
}

