/**
 * Whispers analytics — public surface. Import from '@shared/whispers' (app) or '../shared/whispers' (worker).
 * Deterministic, explainable, no ML dependencies, no DOM. See docs/_handoff/WHISPERS.md.
 */
export * from './types'
export { scrubPII, scrubForStorage, MAX_SCRUB_INPUT, type PiiKind, type ScrubResult } from './scrub'
export { normalizeText, tokenize, contentTerms, stem, canonicalToken, foldDevanagari, foldDigits, questionKey, termSignature, STOPWORDS } from './normalize'
export { detectLanguage, guessLanguage, parseLanguageTag, type LanguageGuess } from './lang'
export { TOPICS, TOPIC_BY_ID, TOPIC_IDS, type TopicDef } from './lexicon'
export { classifyText, topicsForText, analyzeQuestion, assignTopics, OTHER_TOPIC, type TopicMeta, type Assignment, type Classification, type QuestionAnalysis } from './topics'
export { createWhisperReader, whisperFacts, type WhisperReader, type WhisperQuestion } from './api'
export { summarizeWhispers, prepareWhispers, type PreparedWhisper, isDeflection, shoppersAsked, confidenceForCount, findTopic, EMPTY_MESSAGE, METHOD } from './insights'
export { toCsv, parseCsv, csvEscape, needsFormulaGuard, insightsToCsv, whispersToCsv, INSIGHTS_CSV_HEADER, WHISPERS_CSV_HEADER, type CsvCell, type CsvOptions } from './csv'
