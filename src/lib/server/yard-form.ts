// The form actions behind YardForm, shared by first-run setup and Settings.
import { fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { yardInput } from '#lib/schemas/yard.ts';
import { AppError, type Ctx } from './context';
import { db } from './db/index';
import { parseForm } from './forms';
import { searchPlaces } from './geo/geocoding';
import { saveYard } from './services/yard';

const pickedPlace = z.object({
	name: z.string(),
	admin1: z.string().optional(),
	latitude: z.number(),
	longitude: z.number(),
	timeZone: z.string()
});

function context({ locals }: RequestEvent): Ctx {
	if (!locals.actor) redirect(303, '/login');
	return { db, actor: locals.actor, now: new Date() };
}

/** What was typed, to fill the form in again. */
async function typed(event: RequestEvent): Promise<Record<string, string>> {
	context(event);
	const values: Record<string, string> = {};
	for (const [name, value] of await event.request.formData()) {
		if (typeof value === 'string') values[name] = value;
	}
	return values;
}

/** Looks up what is in the search box. Nothing is saved. */
export async function search(event: RequestEvent) {
	const values = await typed(event);
	const query = values.query?.trim();
	if (!query) return { values, searchError: 'Type a town name or ZIP code.' };

	try {
		const places = await searchPlaces(query);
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
	const picked = pickedPlace.parse(JSON.parse(place));
	return {
		values: {
			...values,
			placeName: [picked.name, picked.admin1].filter(Boolean).join(', '),
			latitude: String(picked.latitude),
			longitude: String(picked.longitude),
			timeZone: picked.timeZone
		}
	};
}

/** Saves the profile, or says what is wrong with it. */
export async function save(event: RequestEvent) {
	const ctx = context(event);
	const form = parseForm(yardInput, await event.request.formData());
	if (!form.ok) return fail(422, { fields: form.fields, values: form.values });
	await saveYard(ctx, form.value);
}
