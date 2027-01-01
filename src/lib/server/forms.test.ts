import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { parseForm } from './forms';

const schema = z
	.object({
		name: z.string().trim().min(1, 'Enter a name.'),
		size: z.coerce.number<string>('Enter a number.').positive('Use a number above zero.'),
		password: z.string().min(8, 'Too short.').regex(/\d/, 'Add a digit.'),
		confirmPassword: z.string()
	})
	.refine((v) => v.password === v.confirmPassword, 'The passwords differ.');

function form(entries: Record<string, string | File>) {
	const data = new FormData();
	for (const [key, value] of Object.entries(entries)) data.append(key, value);
	return data;
}

describe('parseForm', () => {
	test('returns the parsed value', () => {
		const data = form({
			name: ' Back lawn ',
			size: '12',
			password: 'abcdefg1',
			confirmPassword: 'abcdefg1'
		});
		expect(parseForm(schema, data)).toEqual({
			ok: true,
			value: { name: 'Back lawn', size: 12, password: 'abcdefg1', confirmPassword: 'abcdefg1' }
		});
	});

	test('returns the first message for each bad field, and what was typed', () => {
		const data = form({ name: '', size: 'big', password: 'abc', confirmPassword: 'abc' });
		expect(parseForm(schema, data)).toEqual({
			ok: false,
			fields: { name: 'Enter a name.', size: 'Enter a number.', password: 'Too short.' },
			values: { name: '', size: 'big' }
		});
	});

	test('puts a message about the whole form under "form"', () => {
		const data = form({
			name: 'Sam',
			size: '1',
			password: 'abcdefg1',
			confirmPassword: 'abcdefg2'
		});
		expect(parseForm(schema, data)).toMatchObject({
			ok: false,
			fields: { form: 'The passwords differ.' }
		});
	});

	test('leaves files out of the echoed values', () => {
		const result = parseForm(schema, form({ name: new File(['x'], 'x.txt') }));
		expect(result).toMatchObject({ ok: false, values: {} });
		expect(result).not.toHaveProperty('values.name');
	});
});
