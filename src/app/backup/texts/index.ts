import type { Language } from '../../i18n/language';
import type { Translation } from '../../i18n/messages/types';
import { backupEn } from './en';
import { backupFr } from './fr';
import { backupVi } from './vi';

export type BackupTexts = typeof backupEn;

/** What Settings › Backup says. It comes with the panel, in every language, for a new tab has no use for it. */
export const BACKUP_TEXTS: Record<Language, Translation<BackupTexts>> = { en: backupEn, fr: backupFr, vi: backupVi };
