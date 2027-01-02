import { z } from 'zod';
import { text } from './text';

/** The finding a choice is about: an item of a program, a rule and a subject. */
export const choiceInput = z.object({ itemId: text(), ruleKey: text(), subject: text() });
