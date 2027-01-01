import type { z } from 'zod';
import { AppError } from './context';

/** The first message for each field, keyed by its path. `form` holds one about the whole input. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
	const fields: Record<string, string> = {};
	for (const issue of error.issues) fields[issue.path.join('.') || 'form'] ??= issue.message;
	return fields;
}

/** What a service was given, or an `invalid` error that names each field that does not fit. */
export function checkInput<T>(schema: z.ZodType<T>, input: unknown): T {
	const result = schema.safeParse(input);
	if (result.success) return result.data;
	const fields = fieldErrors(result.error);
	throw new AppError('invalid', Object.values(fields)[0], fields);
}

/**
 * Checks a submitted form against a schema. On failure, `values` is what was typed, to fill the
 * form in again. It never includes a field with "password" in its name.
 */
export function parseForm<T>(
	schema: z.ZodType<T>,
	data: FormData
):
	| { ok: true; value: T }
	| { ok: false; fields: Record<string, string>; values: Record<string, string> } {
	const input = Object.fromEntries(data);
	const result = schema.safeParse(input);
	if (result.success) return { ok: true, value: result.data };

	const values: Record<string, string> = {};
	for (const [name, value] of Object.entries(input)) {
		if (typeof value === 'string' && !/password/i.test(name)) values[name] = value;
	}
	return { ok: false, fields: fieldErrors(result.error), values };
}
