export const PRINT_OPERATION_ERROR_MESSAGE =
  '印刷処理に失敗しました。時間をおいて再度お試しください。'

export const PRINT_SELECT_EMPTY_MESSAGE = '1 件以上選択してください。'
export const PRINT_SELECT_MAX_MESSAGE = '最大 200 件まで選択できます。'
export const PRINT_SELECT_LABELS_PENDING_MESSAGE =
  '差出人の確認中です。しばらくしてから再度お試しください。'
export const PRINT_SELECT_NO_OK_ON_PAGE_MESSAGE =
  'このページに選択可能なOK行がありません。'
export const PRINT_NO_VALID_ITEMS_MESSAGE =
  '印刷可能な宛名がありません。差出人の紐づけを確認してください。'
export const PRINT_PRUNE_MESSAGE = (count: number) =>
  `${count} 件は削除またはアーカイブ済みのため選択から外しました。`
export const PRINT_RESOLVE_INVALID_MESSAGE =
  '選択に無効な宛名が含まれていたため除外しました。残りで再度お試しください。'
export const PRINT_PDF_FAILED_MESSAGE = 'PDF の生成に失敗しました。'
export const PRINT_SEND_FAILED_MESSAGE =
  'PDF は生成済みですが、送付記録に失敗しました。再試行してください。'
export const PRINT_MOCHU_IN_BATCH_MESSAGE =
  '喪中の宛名が含まれているため送付記録を作成できません。印刷対象を見直してください。'
export const PRINT_PDF_SAVE_FAILED_AFTER_SEND_MESSAGE =
  '送付記録は完了しました。PDF の保存に失敗したので、再ダウンロードしてください。'
export const PRINT_RESNAPSHOT_FAILED_MESSAGE =
  '印刷対象に無効な宛名が含まれています。印刷を中止しました。'
export const PRINT_UNSAVED_LEAVE_MESSAGE =
  '未保存の位置調整があります。このまま移動しますか？'
export const PRINT_TYPE_CHANGE_UNSAVED_MESSAGE =
  '未保存の位置調整があります。種別を切り替えますか？（調整は失われます）'
export const PRINT_PREFS_SAVED_MESSAGE = 'レイアウトを保存しました。'
export const PRINT_TEST_PRINT_INFO_MESSAGE =
  '現在はテスト印刷期間です。印刷はできますが、送付履歴は作成されません。'
export const PRINT_MOCHU_STATUS_LABEL = '喪中'
export const PRINT_MOCHU_LOAD_FAILED_MESSAGE =
  '喪中情報の取得に失敗しました。年賀状の選択を続行できません。時間をおいて再度お試しください。'
export const PRINT_NENGA_TARGET_EXCLUDED_STATUS_LABEL = '対象外'
export const PRINT_NENGA_TARGET_LOAD_FAILED_MESSAGE =
  '年賀状送付対象の取得に失敗しました。年賀状の選択を続行できません。時間をおいて再度お試しください。'
export const PRINT_NENGA_TARGET_PENDING_MESSAGE =
  '年賀状送付対象の確認中です。しばらくしてから再度お試しください。'
export const PRINT_NENGA_TARGET_PRUNE_MESSAGE = (count: number) =>
  `${count} 件は年賀状送付対象外のため選択から外しました。`
export const PRINT_SEND_YEAR_PENDING_MESSAGE =
  '送付年の確認中です。しばらくしてから再度お試しください。'
export const PRINT_COMPLETE_MESSAGE =
  'PDF を保存しました。必要に応じて PDF ビューアから印刷してください。'
export const PRINT_EXCLUDED_BANNER = (count: number) =>
  `${count} 件は差出人未紐づけ／archived のため印刷対象外です。`

export const PRINT_UNSENT_NENGA_TEST_PRINT_MESSAGE =
  '出し忘れ分の作成は、年賀状の送付年が決まる期間だけ使えます。'
export const PRINT_UNSENT_NENGA_EMPTY_MESSAGE =
  'この送付年で、出し忘れの候補はありません。'
export const PRINT_UNSENT_NENGA_NONE_CREATABLE_MESSAGE =
  '作成できる宛名はありません。対象外・喪中・差出人を確認してください。'
export const PRINT_UNSENT_NENGA_LOAD_FAILED_MESSAGE =
  '出し忘れ一覧の取得に失敗しました。時間をおいて再度お試しください。'
export const PRINT_UNSENT_NENGA_TOO_MANY_MESSAGE =
  '作成できる候補が 2000 件を超えています。条件を確認してください。'
export const PRINT_UNSENT_NENGA_TARGET_UPDATE_FAILED_MESSAGE =
  '年賀状送付対象の更新に失敗しました。時間をおいて再度お試しください。'
export const PRINT_UNSENT_NENGA_EXCLUDED_BANNER =
  '差出人未紐づけ／archived、喪中、または年賀状送付対象外の行があります。'
