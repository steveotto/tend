import { PREVIEW_BACKUP_FORMAT } from '../domain/preview-state.ts';
import type {
  PreviewRecoveryErrorName,
  PreviewRecoveryFailure,
  PreviewStorage
} from './preview-storage.ts';

export const PREVIEW_STORAGE_KEY = 'tend2:synthetic-preview';
export const PREVIEW_RAW_RECOVERY_KEY = 'tend2:synthetic-preview:raw-recovery';
export const PREVIEW_V1_RECOVERY_KEY = 'tend2:synthetic-preview:v1-recovery';
export const PREVIEW_V2_RECOVERY_KEY = 'tend2:synthetic-preview:v2-recovery';
export const PREVIEW_V3_RECOVERY_KEY = 'tend2:synthetic-preview:v3-recovery';
export const PREVIEW_V4_RECOVERY_KEY = 'tend2:synthetic-preview:v4-recovery';
export const PREVIEW_V5_RECOVERY_KEY = 'tend2:synthetic-preview:v5-recovery';
export const PREVIEW_V6_RECOVERY_KEY = 'tend2:synthetic-preview:v6-recovery';
export const PREVIEW_V7_RECOVERY_KEY = 'tend2:synthetic-preview:v7-recovery';
export const PREVIEW_V8_RECOVERY_KEY = 'tend2:synthetic-preview:v8-recovery';
export const PREVIEW_V9_RECOVERY_KEY = 'tend2:synthetic-preview:v9-recovery';
export const PREVIEW_V10_RECOVERY_KEY = 'tend2:synthetic-preview:v10-recovery';
export const PREVIEW_V11_RECOVERY_KEY = 'tend2:synthetic-preview:v11-recovery';
export const PREVIEW_V12_RECOVERY_KEY = 'tend2:synthetic-preview:v12-recovery';
export const PREVIEW_V13_RECOVERY_KEY = 'tend2:synthetic-preview:v13-recovery';
export const PREVIEW_V14_RECOVERY_KEY = 'tend2:synthetic-preview:v14-recovery';
export const PREVIEW_V15_RECOVERY_KEY = 'tend2:synthetic-preview:v15-recovery';
export const PREVIEW_V16_RECOVERY_KEY = 'tend2:synthetic-preview:v16-recovery';
export const PREVIEW_V17_RECOVERY_KEY = 'tend2:synthetic-preview:v17-recovery';
export const PREVIEW_V18_RECOVERY_KEY = 'tend2:synthetic-preview:v18-recovery';
export const PREVIEW_V19_RECOVERY_KEY = 'tend2:synthetic-preview:v19-recovery';
export const PREVIEW_V20_RECOVERY_KEY = 'tend2:synthetic-preview:v20-recovery';
export const PREVIEW_V21_RECOVERY_KEY = 'tend2:synthetic-preview:v21-recovery';
export const PREVIEW_V22_RECOVERY_KEY = 'tend2:synthetic-preview:v22-recovery';
export const PREVIEW_V23_RECOVERY_KEY = 'tend2:synthetic-preview:v23-recovery';
export const PREVIEW_V24_RECOVERY_KEY = 'tend2:synthetic-preview:v24-recovery';
export const PREVIEW_V25_RECOVERY_KEY = 'tend2:synthetic-preview:v25-recovery';
export const PREVIEW_V26_RECOVERY_KEY = 'tend2:synthetic-preview:v26-recovery';
export const PREVIEW_V27_RECOVERY_KEY = 'tend2:synthetic-preview:v27-recovery';
export const PREVIEW_V28_RECOVERY_KEY = 'tend2:synthetic-preview:v28-recovery';
export const PREVIEW_V29_RECOVERY_KEY = 'tend2:synthetic-preview:v29-recovery';
export const PREVIEW_V30_RECOVERY_KEY = 'tend2:synthetic-preview:v30-recovery';
export const PREVIEW_V31_RECOVERY_KEY = 'tend2:synthetic-preview:v31-recovery';
export const PREVIEW_V32_RECOVERY_KEY = 'tend2:synthetic-preview:v32-recovery';
export const PREVIEW_V33_RECOVERY_KEY = 'tend2:synthetic-preview:v33-recovery';
export const PREVIEW_V34_RECOVERY_KEY = 'tend2:synthetic-preview:v34-recovery';
export const PREVIEW_V35_RECOVERY_KEY = 'tend2:synthetic-preview:v35-recovery';
export const PREVIEW_V36_RECOVERY_KEY = 'tend2:synthetic-preview:v36-recovery';
export const PREVIEW_V37_RECOVERY_KEY = 'tend2:synthetic-preview:v37-recovery';
export const PREVIEW_V38_RECOVERY_KEY = 'tend2:synthetic-preview:v38-recovery';
export const PREVIEW_V39_RECOVERY_KEY = 'tend2:synthetic-preview:v39-recovery';
export const PREVIEW_V40_RECOVERY_KEY = 'tend2:synthetic-preview:v40-recovery';
export const PREVIEW_V41_RECOVERY_KEY = 'tend2:synthetic-preview:v41-recovery';
export const PREVIEW_V42_RECOVERY_KEY = 'tend2:synthetic-preview:v42-recovery';
export const PREVIEW_V43_RECOVERY_KEY = 'tend2:synthetic-preview:v43-recovery';
export const PREVIEW_V44_RECOVERY_KEY = 'tend2:synthetic-preview:v44-recovery';
export const PREVIEW_V45_RECOVERY_KEY = 'tend2:synthetic-preview:v45-recovery';
export const PREVIEW_V46_RECOVERY_KEY = 'tend2:synthetic-preview:v46-recovery';
export const PREVIEW_V47_RECOVERY_KEY = 'tend2:synthetic-preview:v47-recovery';
export const PREVIEW_V48_RECOVERY_KEY = 'tend2:synthetic-preview:v48-recovery';
export const PREVIEW_V49_RECOVERY_KEY = 'tend2:synthetic-preview:v49-recovery';
export const PREVIEW_V50_RECOVERY_KEY = 'tend2:synthetic-preview:v50-recovery';
export const PREVIEW_V51_RECOVERY_KEY = 'tend2:synthetic-preview:v51-recovery';
export const PREVIEW_V52_RECOVERY_KEY = 'tend2:synthetic-preview:v52-recovery';
export const PREVIEW_V53_RECOVERY_KEY = 'tend2:synthetic-preview:v53-recovery';
export const PREVIEW_V54_RECOVERY_KEY = 'tend2:synthetic-preview:v54-recovery';
export const PREVIEW_V55_RECOVERY_KEY = 'tend2:synthetic-preview:v55-recovery';
export const PREVIEW_V56_RECOVERY_KEY = 'tend2:synthetic-preview:v56-recovery';
export const PREVIEW_V57_RECOVERY_KEY = 'tend2:synthetic-preview:v57-recovery';
export const PREVIEW_V58_RECOVERY_KEY = 'tend2:synthetic-preview:v58-recovery';
export const PREVIEW_V59_RECOVERY_KEY = 'tend2:synthetic-preview:v59-recovery';
export const PREVIEW_V60_RECOVERY_KEY = 'tend2:synthetic-preview:v60-recovery';
export const PREVIEW_V61_RECOVERY_KEY = 'tend2:synthetic-preview:v61-recovery';
export const PREVIEW_V62_RECOVERY_KEY = 'tend2:synthetic-preview:v62-recovery';
export const PREVIEW_V63_RECOVERY_KEY = 'tend2:synthetic-preview:v63-recovery';
export const PREVIEW_V64_RECOVERY_KEY = 'tend2:synthetic-preview:v64-recovery';
export const PREVIEW_V65_RECOVERY_KEY = 'tend2:synthetic-preview:v65-recovery';
export const PREVIEW_V66_RECOVERY_KEY = 'tend2:synthetic-preview:v66-recovery';
export const PREVIEW_V67_RECOVERY_KEY = 'tend2:synthetic-preview:v67-recovery';
export const PREVIEW_V68_RECOVERY_KEY = 'tend2:synthetic-preview:v68-recovery';

type RecoverablePreviewSchemaVersion =
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17
  | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 | 35 | 36
  | 37 | 38 | 39 | 40 | 41 | 42 | 43 | 44 | 45 | 46 | 47 | 48 | 49 | 50 | 51 | 52 | 53 | 54 | 55 | 56 | 57 | 58 | 59 | 60
  | 61 | 62 | 63 | 64 | 65 | 66 | 67 | 68;

const recoveryKeys = {
  1: PREVIEW_V1_RECOVERY_KEY,
  2: PREVIEW_V2_RECOVERY_KEY,
  3: PREVIEW_V3_RECOVERY_KEY,
  4: PREVIEW_V4_RECOVERY_KEY,
  5: PREVIEW_V5_RECOVERY_KEY,
  6: PREVIEW_V6_RECOVERY_KEY,
  7: PREVIEW_V7_RECOVERY_KEY,
  8: PREVIEW_V8_RECOVERY_KEY,
  9: PREVIEW_V9_RECOVERY_KEY,
  10: PREVIEW_V10_RECOVERY_KEY,
  11: PREVIEW_V11_RECOVERY_KEY,
  12: PREVIEW_V12_RECOVERY_KEY,
  13: PREVIEW_V13_RECOVERY_KEY,
  14: PREVIEW_V14_RECOVERY_KEY,
  15: PREVIEW_V15_RECOVERY_KEY,
  16: PREVIEW_V16_RECOVERY_KEY,
  17: PREVIEW_V17_RECOVERY_KEY,
  18: PREVIEW_V18_RECOVERY_KEY,
  19: PREVIEW_V19_RECOVERY_KEY,
  20: PREVIEW_V20_RECOVERY_KEY,
  21: PREVIEW_V21_RECOVERY_KEY,
  22: PREVIEW_V22_RECOVERY_KEY,
  23: PREVIEW_V23_RECOVERY_KEY,
  24: PREVIEW_V24_RECOVERY_KEY,
  25: PREVIEW_V25_RECOVERY_KEY,
  26: PREVIEW_V26_RECOVERY_KEY,
  27: PREVIEW_V27_RECOVERY_KEY,
  28: PREVIEW_V28_RECOVERY_KEY,
  29: PREVIEW_V29_RECOVERY_KEY,
  30: PREVIEW_V30_RECOVERY_KEY,
  31: PREVIEW_V31_RECOVERY_KEY,
  32: PREVIEW_V32_RECOVERY_KEY,
  33: PREVIEW_V33_RECOVERY_KEY,
  34: PREVIEW_V34_RECOVERY_KEY,
  35: PREVIEW_V35_RECOVERY_KEY,
  36: PREVIEW_V36_RECOVERY_KEY,
  37: PREVIEW_V37_RECOVERY_KEY,
  38: PREVIEW_V38_RECOVERY_KEY,
  39: PREVIEW_V39_RECOVERY_KEY,
  40: PREVIEW_V40_RECOVERY_KEY,
  41: PREVIEW_V41_RECOVERY_KEY,
  42: PREVIEW_V42_RECOVERY_KEY,
  43: PREVIEW_V43_RECOVERY_KEY,
  44: PREVIEW_V44_RECOVERY_KEY,
  45: PREVIEW_V45_RECOVERY_KEY,
  46: PREVIEW_V46_RECOVERY_KEY,
  47: PREVIEW_V47_RECOVERY_KEY,
  48: PREVIEW_V48_RECOVERY_KEY,
  49: PREVIEW_V49_RECOVERY_KEY,
  50: PREVIEW_V50_RECOVERY_KEY,
  51: PREVIEW_V51_RECOVERY_KEY,
  52: PREVIEW_V52_RECOVERY_KEY,
  53: PREVIEW_V53_RECOVERY_KEY,
  54: PREVIEW_V54_RECOVERY_KEY,
  55: PREVIEW_V55_RECOVERY_KEY,
  56: PREVIEW_V56_RECOVERY_KEY,
  57: PREVIEW_V57_RECOVERY_KEY,
  58: PREVIEW_V58_RECOVERY_KEY,
  59: PREVIEW_V59_RECOVERY_KEY,
  60: PREVIEW_V60_RECOVERY_KEY,
  61: PREVIEW_V61_RECOVERY_KEY,
  62: PREVIEW_V62_RECOVERY_KEY,
  63: PREVIEW_V63_RECOVERY_KEY,
  64: PREVIEW_V64_RECOVERY_KEY,
  65: PREVIEW_V65_RECOVERY_KEY,
  66: PREVIEW_V66_RECOVERY_KEY,
  67: PREVIEW_V67_RECOVERY_KEY,
  68: PREVIEW_V68_RECOVERY_KEY
} as const satisfies Record<RecoverablePreviewSchemaVersion, string>;

export type ProposedRecoveryResult =
  | { kind: 'preserved'; key: string; raw: string }
  | { kind: 'conflict'; key: string; existingRaw: string }
  | { kind: 'active-conflict'; actualRaw: string | null }
  | { kind: 'unsupported'; message: string }
  | { kind: 'error'; failure: PreviewRecoveryFailure };

function safeRecoveryErrorName(error: unknown): PreviewRecoveryErrorName {
  try {
    if (typeof error === 'object' && error !== null && 'name' in error) {
      const name = error.name;
      if (typeof name === 'string') {
        switch (name) {
          case 'QuotaExceededError':
          case 'SecurityError':
          case 'InvalidStateError':
          case 'UnknownError':
            return name;
        }
      }
    }
  } catch {
    return 'UnknownError';
  }
  return 'UnknownError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecoverablePreviewSchemaVersion(value: unknown): value is RecoverablePreviewSchemaVersion {
  return typeof value === 'number' && Object.hasOwn(recoveryKeys, value);
}

export function proposedV4SourceVersionForRaw(
  raw: string
): RecoverablePreviewSchemaVersion | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const envelope = parsed;
    if (envelope.format !== PREVIEW_BACKUP_FORMAT) return null;
    return isRecoverablePreviewSchemaVersion(envelope.schemaVersion) ? envelope.schemaVersion : null;
  } catch {
    return null;
  }
}

export function preserveProposedV4SourceRecovery(
  storage: PreviewStorage,
  raw: string
): ProposedRecoveryResult {
  const key = proposedV4RecoveryKeyForRaw(raw);
  if (!key) {
    return { kind: 'unsupported', message: 'The source envelope version has no approved recovery key.' };
  }

  let actualRaw: string | null;
  try {
    actualRaw = storage.getItem(PREVIEW_STORAGE_KEY);
  } catch (error) {
    return {
      kind: 'error',
      failure: { kind: 'storage-read-exception', errorName: safeRecoveryErrorName(error) }
    };
  }
  if (actualRaw !== raw) return { kind: 'active-conflict', actualRaw };

  let existingRaw: string | null;
  try {
    existingRaw = storage.getItem(key);
  } catch (error) {
    return {
      kind: 'error',
      failure: { kind: 'storage-read-exception', errorName: safeRecoveryErrorName(error) }
    };
  }
  if (existingRaw === raw) return { kind: 'preserved', key, raw };
  if (existingRaw !== null) return { kind: 'conflict', key, existingRaw };

  try {
    storage.setItem(key, raw);
  } catch (error) {
    return {
      kind: 'error',
      failure: { kind: 'backup-write-exception', errorName: safeRecoveryErrorName(error) }
    };
  }

  let actualRawAfterCopy: string | null;
  let recoveryRaw: string | null;
  try {
    actualRawAfterCopy = storage.getItem(PREVIEW_STORAGE_KEY);
    recoveryRaw = storage.getItem(key);
  } catch (error) {
    return {
      kind: 'error',
      failure: { kind: 'read-back-exception', errorName: safeRecoveryErrorName(error) }
    };
  }
  if (actualRawAfterCopy !== raw) return { kind: 'active-conflict', actualRaw: actualRawAfterCopy };
  if (recoveryRaw !== raw) return { kind: 'error', failure: { kind: 'exact-byte-mismatch' } };
  return { kind: 'preserved', key, raw };
}

export function proposedV4RecoveryKeyForRaw(raw: string): string | null {
  const version = proposedV4SourceVersionForRaw(raw);
  return version === null ? null : recoveryKeys[version];
}
