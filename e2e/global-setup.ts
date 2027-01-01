import postgres from 'postgres';
import { adminUrl, databaseNames } from './database';

/** Gives every run empty databases. The apps under test start after this and migrate them. */
export default async function globalSetup() {
	const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
	try {
		for (const name of Object.values(databaseNames)) {
			await admin`drop database if exists ${admin(name)} with (force)`;
			await admin`create database ${admin(name)}`;
		}
	} finally {
		await admin.end();
	}
}
