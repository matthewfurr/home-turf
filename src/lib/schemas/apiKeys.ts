import { z } from 'zod';
import { text } from './text';

export const MAX_KEY_NAME = 60;
const missingName = 'Enter a name for the key.';

export const apiKeyInput = z.object({
	name: text(missingName)
		.trim()
		.min(1, missingName)
		.max(MAX_KEY_NAME, `Use ${MAX_KEY_NAME} characters or fewer.`)
});
