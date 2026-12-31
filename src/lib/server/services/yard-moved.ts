// How the yard service says that the yard is somewhere new, without knowing who listens. The jobs
// register here, so the service, and the command-line script and tests with it, never loads them.

type Listener = () => Promise<unknown>;

let listener: Listener | undefined;

/** Sets who is told, in place of anyone before. */
export function onYardMoved(next: Listener | undefined): void {
	listener = next;
}

/** Tells the listener, if there is one. It is not waited for, and its failure is only logged. */
export function yardMoved(): void {
	new Promise((resolve) => resolve(listener?.())).catch((error) =>
		console.error('Soil readings could not be asked for:', error)
	);
}
