import { z } from 'zod';
import type { Place } from '#lib/server/geo/geocoding.ts';
import { text as storedText } from './text';

export type YardInput = {
	name: string;
	placeName: string;
	latitude: number;
	longitude: number;
	/** IANA, such as 'America/New_York'. */
	timeZone: string;
	/** USDA hardiness zone, such as '8b'. */
	hardinessZone: string;
	/** Average dates, 'MM-DD'. */
	lastSpringFrost: string;
	firstFallFrost: string;
};

/** The USDA's half zones, from the coldest. */
export const hardinessZones = Array.from({ length: 13 }, (_, i) => [
	`${i + 1}a`,
	`${i + 1}b`
]).flat();

export type Yard = YardInput & { updatedAt: Date };

/** A number, or the text a form submits for one. Left blank it is refused, not read as 0. */
function coordinate(limit: number, message: string) {
	return z.preprocess(
		(value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value),
		z.number(message).min(-limit, message).max(limit, message)
	);
}

function text(max: number, missing: string) {
	return storedText(missing).trim().min(1, missing).max(max, `Use ${max} characters or fewer.`);
}

/** Intl also takes offsets such as '+05:00', which are not zone names. */
function isTimeZone(value: string): boolean {
	if (!/^[A-Za-z]/.test(value)) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

/** A day that comes round each year. 2000 was a leap year, so 29 February counts. */
function isMonthDay(value: string): boolean {
	const date = new Date(`2000-${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(5, 10) === value;
}

function monthDay(message: string) {
	return storedText(message).refine(isMonthDay, message);
}

const latitude = coordinate(90, 'Enter a latitude from -90 to 90.');
const longitude = coordinate(180, 'Enter a longitude from -180 to 180.');
const timeZone = storedText('Enter a time zone.')
	.trim()
	.refine(isTimeZone, 'Enter a time zone, like America/New_York.');
const placeName = text(120, 'Enter a place name.');

/** A search result sent back as the one picked. It gives the form's four location fields. */
export const pickedPlace = z
	.object({
		name: placeName,
		admin1: storedText().trim().max(120).optional(),
		latitude,
		longitude,
		timeZone
	})
	.transform(({ name, admin1, ...rest }) => ({
		...rest,
		placeName: [name, admin1].filter(Boolean).join(', ')
	}))
	// The name and state together have to fit the field they fill.
	.refine((place) => placeName.safeParse(place.placeName).success);

export const placeQuery = text(120, 'Type a town name or ZIP code.');

export const yardInput: z.ZodType<YardInput> = z.object({
	name: text(80, 'Enter a name for your yard.'),
	placeName,
	latitude,
	longitude,
	timeZone,
	hardinessZone: z.enum(hardinessZones, 'Choose a zone.'),
	lastSpringFrost: monthDay('Choose the average last spring frost date.'),
	firstFallFrost: monthDay('Choose the average first fall frost date.')
});

/** What the yard form's actions send back to it. */
export type YardFormState = {
	values?: Record<string, string>;
	fields?: Record<string, string>;
	places?: Place[];
	searchError?: string;
	saved?: boolean;
};
