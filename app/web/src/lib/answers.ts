import { readAnswers, type Answer, type AnswerMode, type AnswersResponse } from '../../../shared/answers';
import type { InstrumentId } from '../../../shared/instruments';
import { account } from './account.svelte';
import { api } from './api';
import { flush, guestAttempts } from './sync';

/** Every answer in one drill on one instrument, oldest first: an account's from the server, a guest's from this tab. */
export async function loadAnswers(mode: AnswerMode, inst: InstrumentId): Promise<Answer[]> {
  if (!account.user) return guestAttempts().filter((a) => a.mode === mode && (a.instrument ?? 'guitar') === inst);
  await flush(); // include answers still waiting to be sent
  return readAnswers(await api<AnswersResponse>('GET', `/api/answers?mode=${mode}&instrument=${inst}`), mode, inst);
}
