import { ai } from '../../../shared/ai';
import type { InstrumentId } from '../../../shared/instruments';

export const INSTRUMENT_LABEL: Record<InstrumentId, string> = { guitar: ai('Guitar'), bass: ai('Bass') };
