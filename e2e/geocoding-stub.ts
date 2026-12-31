// Stands in for Open-Meteo's place search and forecast, so the end-to-end tests never reach the
// internet. A search for "unavailable" fails, as the real service would if it were down.
import { createServer } from 'node:http';

const columbia = {
	name: 'Columbia',
	admin1: 'South Carolina',
	latitude: 34.0007,
	longitude: -81.0348,
	timezone: 'America/New_York'
};

/** Noon readings of 14.5°C for the past week and today. */
function forecast() {
	const time = Array.from({ length: 8 }, (_, i) => {
		const day = new Date(Date.now() - (7 - i) * 86_400_000).toISOString().slice(0, 10);
		return `${day}T12:00`;
	});
	return { hourly: { time, soil_temperature_6cm: time.map(() => 14.5) } };
}

createServer((request, response) => {
	const { pathname, searchParams } = new URL(request.url ?? '/', 'http://localhost');
	if (pathname === '/v1/forecast') {
		response.writeHead(200, { 'content-type': 'application/json' });
		response.end(JSON.stringify(forecast()));
		return;
	}
	const name = searchParams.get('name');
	response.writeHead(name === 'unavailable' ? 500 : 200, { 'content-type': 'application/json' });
	response.end(JSON.stringify(name === 'Columbia' ? { results: [columbia] } : {}));
}).listen(4174, '127.0.0.1');
