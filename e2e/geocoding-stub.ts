// Stands in for Open-Meteo's place search, forecast and archive, and for Agromonitoring's polygons
// and soil, so the end-to-end tests never reach the internet. Agromonitoring refuses the key
// "refused-key". A search for "unavailable" fails, as the real service would if it were down.
import { createServer } from 'node:http';

const columbia = {
	name: 'Columbia',
	admin1: 'South Carolina',
	latitude: 34.0007,
	longitude: -81.0348,
	timezone: 'America/New_York'
};

/** Noon readings of 14.5°C and no rain, for the past week, today and the 15 days after. */
function forecast() {
	const days = Array.from({ length: 23 }, (_, i) =>
		new Date(Date.now() + (i - 7) * 86_400_000).toISOString().slice(0, 10)
	);
	return {
		hourly: {
			time: days.map((day) => `${day}T12:00`),
			soil_temperature_6cm: days.map(() => 14.5)
		},
		daily: { time: days, precipitation_sum: days.map(() => 0) }
	};
}

const noDays = { hourly: { time: [], soil_temperature_6cm: [] } };

createServer((request, response) => {
	const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost');
	if (pathname === '/v1/forecast' || pathname === '/v1/history') {
		response.writeHead(200, { 'content-type': 'application/json' });
		// The archive is asked for past years, of which the stub has nothing.
		response.end(JSON.stringify(pathname === '/v1/history' ? noDays : forecast()));
		return;
	}
	if (pathname === '/agro/1.0/polygons' || pathname === '/agro/1.0/soil') {
		const status = searchParams.get('appid') === 'refused-key' ? 401 : 200;
		response.writeHead(status, { 'content-type': 'application/json' });
		const soil = { dt: Math.floor(Date.now() / 1000), t10: 288.15, moisture: 0.2, t0: 290 };
		response.end(JSON.stringify(pathname.endsWith('polygons') ? { id: 'stub-polygon' } : soil));
		return;
	}
	const name = searchParams.get('name');
	response.writeHead(name === 'unavailable' ? 500 : 200, { 'content-type': 'application/json' });
	response.end(JSON.stringify(name === 'Columbia' ? { results: [columbia] } : {}));
}).listen(4174, '127.0.0.1');
