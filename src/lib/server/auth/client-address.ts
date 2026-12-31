/** The one header Better Auth reads a client's address from. Only the server sets it. */
export const CLIENT_ADDRESS_HEADER = 'x-home-turf-client-address';

/**
 * Records who a request came from, replacing anything the client sent under that name, so nobody
 * can choose which rate-limit bucket they count towards. If the address cannot be told, the header
 * is left off and the request shares one bucket with every other such request.
 */
export function setClientAddress(headers: Headers, getClientAddress: () => string): void {
	headers.delete(CLIENT_ADDRESS_HEADER);
	try {
		headers.set(CLIENT_ADDRESS_HEADER, getClientAddress());
	} catch {
		// No known address: the shared bucket.
	}
}
