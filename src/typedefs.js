// ============================================================
// 型別說明（JSDoc）：資料結構與可抽換的介面
// 只用於說明與編輯器提示，執行時不會載入。
// 其他檔案可用 /** @type {import('./typedefs.js').WordRecord} */ 參考。
// ============================================================

// ---------- 基本 ----------

/** @typedef {1 | 2 | 3 | 4 | 5} TierId */
/** @typedef {'CORRECT' | 'WRONG' | 'NEUTRAL'} AnswerResult */
/** @typedef {'freq_times' | 'tier_freq_times' | 'tier_score_freq_times'} IndexName */

// ---------- vocabulary_dict（規格書 3.1） ----------

/**
 * @typedef {Object} VocabularyEntry
 * @property {string} word
 * @property {string} [ipa]
 * @property {{ pos: string, meaning_zh: string }[]} [parts_of_speech]
 * @property {unknown[]} [collocations]
 * @property {{ en: string, zh: string }[]} [short_sentences]
 */

/**
 * @typedef {Object} VocabularyDict
 * @property {string} title
 * @property {string} description
 * @property {Record<string, VocabularyEntry>} words
 */

// ---------- learning_state（規格書 3.2） ----------

/**
 * 單字紀錄，不可變（R-66）。
 * @typedef {Object} WordRecord
 * @property {string} word_key
 * @property {TierId} tier
 * @property {number} freq_times
 * @property {number} score
 */

/**
 * @typedef {Object} CycleState
 * @property {string} active_strategy_id
 * @property {string | null} pending_strategy_id
 * @property {string} scoring_strategy_id
 * @property {number} cycle_size
 * @property {Record<string, number>} remaining_quotas
 * @property {string | null} last_decay_sweep_at ISO 8601
 */

/**
 * @typedef {Object} TierState
 * @property {TierId} tier
 * @property {number} freq_min
 * @property {number} freq_max
 * @property {{}} words 保留欄位，一律為 {}（R-62）
 */

/** @typedef {Partial<Record<IndexName, string[]>>} Indexes */

/**
 * @typedef {Object} LearningState
 * @property {number} schema_version
 * @property {CycleState} cycle_state
 * @property {Record<'tier-1'|'tier-2'|'tier-3'|'tier-4'|'tier-5', TierState>} tiers
 * @property {Record<string, WordRecord>} words
 * @property {Indexes} indexes
 */

// ---------- 索引查詢條件（規格書 3.6；min / max 含邊界，省略 = 不限） ----------

/** @typedef {{ minFreq?: number, maxFreq?: number, limit?: number }} FreqTimesQuery */
/** @typedef {{ tier: TierId, minFreq?: number, maxFreq?: number, limit?: number }} TierFreqTimesQuery */
/** @typedef {{ tier: TierId, minScore?: number, maxScore?: number, limit?: number }} TierScoreFreqTimesQuery */

// ---------- 策略設定檔（規格書 3.5） ----------

/**
 * @typedef {Object} TierConfig
 * @property {string} label
 * @property {[number, number]} score_range
 * @property {Record<AnswerResult, number>} weights
 * @property {{ penalty_per_step: number, max_penalty: number }} time_decay
 */

/** @typedef {{ diff_threshold: number, min_plus_offset: number }} AntiSkew */

/**
 * @typedef {Object} QuotaStrategyConfig
 * @property {string} strategy_id
 * @property {string} strategy_name
 * @property {'QUOTA_ROUND_ROBIN'} scheduler
 * @property {{ min: number, max: number }} score_bounds
 * @property {{ tier: TierId, score: number }} new_item_defaults
 * @property {{ size: number, tier_quotas: Record<string, number> }} cycle
 * @property {AntiSkew} anti_skew
 * @property {Record<string, TierConfig>} tiers
 */

/**
 * @typedef {Object} RandomStrategyConfig
 * @property {string} strategy_id
 * @property {string} strategy_name
 * @property {'RANDOM_TIER'} scheduler
 */

/** @typedef {QuotaStrategyConfig | RandomStrategyConfig} StrategyConfig */

// ---------- 對外 ----------

/**
 * @typedef {Object} Question
 * @property {'QUESTION'} kind
 * @property {string} word_key
 * @property {TierId} tier_plan 出題時計畫的 Tier，結算時帶回（R-12）
 * @property {TierId} tier_actual 遞補後實際取字的 Tier
 * @property {VocabularyEntry | null} content
 */
/** @typedef {{ kind: 'NO_WORD' }} NoWord */
/** @typedef {{ word_key: string, tier_plan: TierId, result: AnswerResult }} Answer */

// ============================================================
// 可抽換的介面：實作這些方法的物件即可替換預設實作
// ============================================================

/**
 * 策略介面 1：出題排程（預設：QuotaRoundRobinScheduler、RandomTierScheduler）
 * @typedef {Object} TierScheduler
 * @property {boolean} consumesQuota
 * @property {() => TierId} nextTierPlan 不扣配額
 * @property {(tierPlan: TierId) => void} onAnswered 作答後扣配額（R-12）
 * @property {() => boolean} isCycleEnd
 * @property {() => void} startNewCycle
 */

/**
 * 策略介面 2：計分（預設：ConfigScoringPolicy）
 * @typedef {Object} ScoringPolicy
 * @property {string} strategyId
 * @property {() => { min: number, max: number }} bounds
 * @property {() => { tier: TierId, score: number }} newItemDefaults
 * @property {(score: number) => number} clamp
 * @property {(score: number) => TierId} tierOf
 * @property {(tier: TierId, result: AnswerResult) => number} weight
 * @property {(tier: TierId, days: number) => number} decayPenalty
 * @property {() => Record<TierId, [number, number]>} scoreRanges
 */

/**
 * 策略介面 3：遞補（預設：DescendingRestartFallback）
 * @typedef {Object} FallbackPolicy
 * @property {(tierPlan: TierId, hasWords: (t: TierId) => boolean) => TierId | null} resolve
 */

/**
 * 策略介面 4：選字（預設：LowestFrequencyPicker）
 * @typedef {Object} WordPicker
 * @property {(tier: TierId, antiSkew: AntiSkew | null) => WordRecord} pick
 */

/**
 * 索引策略（預設：FreqTimesIndex、TierFreqTimesIndex、TierScoreFreqTimesIndex）
 * @typedef {Object} IndexStrategy
 * @property {IndexName} name
 * @property {(a: WordRecord, b: WordRecord) => number} compare
 * @property {(record: WordRecord) => void} insert
 * @property {(record: WordRecord) => void} remove 以舊資料的排序鍵定位
 * @property {(query: object) => string[]} search 依排序回傳 word_key
 * @property {(sortedRecords: WordRecord[]) => void} build
 * @property {() => string[]} toArray
 * @property {() => number} size
 */

/**
 * 仲介層（預設：DefaultIndexMediator）
 * @typedef {Object} IndexMediator
 * @property {(record: WordRecord) => void} onAdd
 * @property {(oldRecord: WordRecord, newRecord: WordRecord) => void} onUpdate
 * @property {(records: WordRecord[]) => void} rebuildAll
 */

/**
 * 資料調用（預設：LocalWordDataAccess）
 * @typedef {Object} WordDataAccess
 * @property {(wordKey: string) => WordRecord | null} get
 * @property {() => WordRecord[]} all
 * @property {(index: IndexName, query: object) => string[]} search
 * @property {(record: WordRecord) => void} addWord
 * @property {(oldRecord: WordRecord, newRecord: WordRecord) => void} updateWord
 * @property {() => void} rebuildAll
 * @property {(words: Record<string, WordRecord>, indexes: Indexes) => void} load
 * @property {() => Indexes} snapshotIndexes
 */

/**
 * localStorage 存取（預設：LocalStorageLearningStateStore）
 * @typedef {Object} LearningStateStore
 * @property {(key: string) => LearningState | null} read 沒有或解析失敗 → null（R-73）
 * @property {(key: string, state: LearningState) => void} write
 * @property {(key: string) => void} remove 只刪這個 key（R-75）
 */

/**
 * 相對路徑的靜態檔（預設：FetchStateFileSource）
 * @typedef {Object} StateFileSource
 * @property {(key: string) => Promise<LearningState | null>} fetchLearningState
 * @property {() => Promise<LearningState>} fetchTemplate
 */

/**
 * 載入時的資料處理（R-72，內容待定；預設不做任何事）
 * @typedef {Object} LearningStateProcessor
 * @property {(state: LearningState, vocabulary: VocabularyDict) => LearningState} process
 */

/** @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void, removeItem(key: string): void }} StorageLike */
/** @typedef {{ now(): Date }} Clock */
/** @typedef {{ nextInt(minInclusive: number, maxInclusive: number): number }} RandomSource */
/** @typedef {(path: string) => Promise<unknown | null>} FetchJson */
/** @typedef {(filename: string, text: string) => void} Download */

export {};
