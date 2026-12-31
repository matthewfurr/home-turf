import { z } from 'zod';

/** A link a page may show: `javascript:` and the like never get through. */
export const webAddress = z.url({
	protocol: /^https?$/,
	error: 'Enter a web address starting with http or https.'
});
