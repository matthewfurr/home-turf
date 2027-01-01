import { expect, test } from 'vitest';
import { z } from 'zod';
import { fail, readBody } from './respond';

/** A body that fails to be read, as the server's does past its size limit. */
function failing(error: Error): Request {
	const body = new ReadableStream({ start: (controller) => controller.error(error) });
	return new Request('http://localhost/', { method: 'POST', body, duplex: 'half' } as RequestInit);
}

async function refusal(request: Request) {
	const error: unknown = await readBody(request, z.object({})).catch((e: unknown) => e);
	const res = fail(error);
	return { status: res.status, body: (await res.json()) as unknown };
}

test('a body over the size limit is 413', async () => {
	// What the Node adapter's request stream fails with.
	const tooLarge = Object.assign(new Error('over BODY_SIZE_LIMIT'), { status: 413 });
	expect(await refusal(failing(tooLarge))).toEqual({
		status: 413,
		body: { error: { code: 'invalid', message: 'The body is too large.' } }
	});
});

test('a body that cannot be read for another reason is 422', async () => {
	expect(await refusal(failing(new Error('closed')))).toMatchObject({
		status: 422,
		body: { error: { code: 'invalid' } }
	});
});
