// Stands in for Open-Meteo's place search, so the end-to-end tests never reach the internet.
// A search for "unavailable" fails, as the real service would if it were down.
import { createServer } from 'node:http';

const columbia = {
	name: 'Columbia',
	admin1: 'South Carolina',
	latitude: 34.0007,
	longitude: -81.0348,
	timezone: 'America/New_York'
};

createServer((request, response) => {
	const name = new URL(request.url ?? '/', 'http://localhost').searchParams.get('name');
	response.writeHead(name === 'unavailable' ? 500 : 200, { 'content-type': 'application/json' });
	response.end(JSON.stringify(name === 'Columbia' ? { results: [columbia] } : {}));
}).listen(4174, '127.0.0.1');
