// The form actions behind YardForm, shared by first-run setup and Settings.
import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { pickedPlace, placeQuery, yardInput } from '#lib/schemas/yard.ts';
import { AppError, type Ctx } from './context';
import { db } from './db/index';
import { parseForm } from './forms';
import { searchPlaces } from './geo/geocoding';
import { saveYard } from './services/yard';

function context({ locals }: RequestEvent): Ctx {
	if (!locals.actor) redirect(303, '/login');
	return { db, actor: locals.actor, now: new Date() };
}

/** A body that is not a form gives nothing. */
function formData(event: RequestEvent): Promise<FormData> {
	return event.request.formData().catch(() => new FormData());
}

/** What was typed, to fill the form in again. */
async function typed(event: RequestEvent): Promise<Record<string, string>> {
	context(event);
	const values: Record<string, string> = {};
	for (const [name, value] of await formData(event)) {
		if (typeof value === 'string') values[name] = value;
	}
	return values;
}

/** Looks up what is in the search box. Nothing is saved. */
export async function search(event: RequestEvent) {
	const values = await typed(event);
	const query = placeQuery.safeParse(values.query);
	if (!query.success) {
		return fail(422, { values, searchError: 'Type a town name or ZIP code.' });
	}

	try {
		const places = await searchPlaces(query.data);
		delete values.manual;
		return { values, places };
	} catch (e) {
		if (!(e instanceof AppError && e.code === 'unavailable')) throw e;
		// The form then asks for the location by hand.
		return { values: { ...values, manual: '1' } };
	}
}

/** Fills the location in from a search result. Without JavaScript, this is how one is picked. */
export async function pick(event: RequestEvent) {
	const { place, ...values } = await typed(event);
	const picked = pickedPlace.safeParse(parseJson(place));
	if (!picked.success) {
		return fail(422, { values, searchError: 'That place could not be used. Search again.' });
	}
	const { latitude, longitude, ...rest } = picked.data;
	return {
		values: { ...values, ...rest, latitude: String(latitude), longitude: String(longitude) }
	};
}

function parseJson(text: string | undefined): unknown {
	try {
		return JSON.parse(text ?? '');
	} catch {
		return undefined;
	}
}

/** Saves the profile, or says what is wrong with it. */
export async function save(event: RequestEvent) {
	const ctx = context(event);
	const form = parseForm(yardInput, await formData(event));
	if (!form.ok) return fail(422, { fields: form.fields, values: form.values });
	await saveYard(ctx, form.value);
}
